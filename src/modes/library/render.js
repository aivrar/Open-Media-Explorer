/**
 * The render layer. Reads state.js + filter.js, writes DOM.
 *
 * All "show something on screen" lives here - the cards grid, the stable
 * collection summary at the top of the results pane, the sentinel-status line
 * at the bottom, the sidebar counts/statuses, and the lazy-DOM render-window logic
 * that decides how many cards are actually mounted at once.
 *
 * Pure outputs: no fetching, no state mutation beyond `view.renderLimit`
 * (which is render-layer state about *how much we've drawn*, not about the
 * data we have).
 */

import { retireStationEq, stationEqControl } from './eq-pins.js';
import { closeEqQuickMenu, isEqPresetDrag } from '../../lib/eq-quick-menu.js';
import {
  getState, isFavorite, isLocalFileFavorite, addFavorite, removeFavorite, moveFavorite,
  favoriteGroupMoves, moveFavoriteGroup, moveFavoriteGroupTo,
} from '../../lib/state.js';
import { FAVORITES_SORT_MANUAL, normalizeFavoritesSort } from '../../lib/favorites-order.js';
import { isPlaceholderFavorite } from '../../lib/station-stream-addresses.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { favoriteGroupsSnapshot, UNCATEGORIZED } from '../../lib/favorite-groups.js';
import { syncFavoriteTitles } from './favorite-titles.js';
import { startReorderScroll } from './reorder-scroll.js';
import { buildCategoryButton, closeCategoryMenu, closeDetachedCategoryMenu, updateCategoryButton } from './card-category.js';
import {
  canonicalArtworkUrl, computerItemArtSource, getComputerArtEpoch, isArtworkRelayUrl, isStationImageSource,
  playlistCoverSourceFor, stationImageSourceFor,
} from '../../lib/artwork.js';
import { SOURCES, getSourceLabel } from '../../lib/sources.js';
import { el, setDescriptionReference } from './utils.js';
import { artworkInitials, initialsHue } from '../../lib/initials.js';
import { lastPlayedStationAddress, stationStreamLabel, streamTooltipLine } from '../../lib/played-streams.js';
import { isComputerItem, shownLicense } from '../../lib/item-model.js';
import { isComputerMediaLocked } from '../../lib/computer-lock.js';
import {
  view, renderedIds,
  RENDER_LIMIT_INITIAL, RENDER_LIMIT_STEP, RENDER_WINDOW_MAX,
  thumbHydration,
} from './state.js';
import { filterItems } from './filter.js';
import { isPersonalSource, libraryPool, personalFilters } from './personal.js';
import { normalizePersonalTypes, personalTypeFilterLabels, PERSONAL_TYPES, PLAYLIST_TYPES } from './personal-types.js';
import { pressTypeButton, syncPersonalControls } from './personal-controls.js';
import { getPlaylistItems, playlistBadgeName, playlistsLoaded } from '../../lib/playlists.js';
import { carriesFiles } from '../../lib/playlist-drop.js';
import { mountPictureDropPreview } from './picture-drop.js';
import { didNotPlayNote } from '../../lib/did-not-play-view.js';
import {
  getThumbnailHydrationSignal, insertThumbImage, requestThumbnailHydration,
  resetThumbnailHydrationScope,
  THUMBNAIL_EAGER_CARD_COUNT,
} from './thumbnails.js';
import { streamFailoverStatus, syncBrokenNextVisibility } from '../../lib/player.js';
import { openDetail } from './detail.js';
import { COMPUTER_OFFLINE_TOOLTIP } from '../../lib/computer-play.js';
import { computerCardSubtitle, playLibraryItem, updateComputerHits } from './computer.js';
import { syncComputerSource } from './sidebar.js';
import {
  contentBadgeText, isContentAllowed,
} from '../../lib/content-rating.js';

// Shared shell refs - set by shell.js once, read here.
import { ui } from './shell-refs.js';

const SOURCE_ID_SET = new Set(SOURCES.map((source) => source.id));

let filteredCache = {
  pool: null,
  poolLength: 0,
  context: '',
  revision: -1,
  items: [],
};

let filteredComputerCache = { hits: null, context: '', items: [] };

const browseTitleCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });
let sortedBrowseCache = { source: null, length: -1, revision: -1, items: [] };

function sortBrowseByName(items) {
  const revision = Number(view.catalogRevision) || 0;
  if (sortedBrowseCache.source === items && sortedBrowseCache.length === items.length && sortedBrowseCache.revision === revision) {
    return sortedBrowseCache.items;
  }
  const keyed = items.map((item, index) => ({
    item,
    index,
    key: typeof item?.title === 'string' ? item.title.trim() : '',
  }));
  keyed.sort((a, b) => {
    if (Boolean(a.key) !== Boolean(b.key)) return a.key ? -1 : 1;
    return browseTitleCollator.compare(a.key, b.key) || a.index - b.index;
  });
  const sorted = keyed.map(({ item }) => item);
  sortedBrowseCache = { source: items, length: items.length, revision, items: sorted };
  return sorted;
}

function filterContextSignature() {
  const settings = getState().settings;
  return JSON.stringify([
    view.activeSource,
    view.playlistId,
    isPersonalSource() ? personalFilters() : null,
    view.filters.type,
    normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web'),
    view.filters.sort === 'name' ? 'name' : 'default',
    view.filters.country,
    view.filters.language,
    view.filters.yearMin,
    view.filters.yearMax,
    settings.showExplicitContent === true,
    isComputerMediaLocked(settings),
    SOURCES.map((source) => settings.enabledSources[source.id] !== false ? 1 : 0).join(''),
  ]);
}

/** Cache the current filtered pool and inspect only appended pages while the
 * filter context is unchanged. Destructive/snapshot mutations force one full
 * pass, while ordinary continuous collection stays proportional to page size. */
export function filteredItemsForCurrentView(pool = view.items) {
  const context = filterContextSignature();
  const items = filteredProviderOrPersonalItems(pool, context + (view.lastQuery || '').trim());
  if (isPersonalSource()) return items;
  let combined = items;
  if (pool === view.items && view.computerHits.length) {
    const localContext = context + (view.query || '').trim();
    if (filteredComputerCache.hits !== view.computerHits || filteredComputerCache.context !== localContext) {
      filteredComputerCache = { hits: view.computerHits, context: localContext, items: filterItems(view.computerHits) };
    }
    const local = filteredComputerCache.items;
    if (local.length) combined = [...local, ...items];
  }
  const located = view.locatedStation;
  if (located && !(view.query || '').trim() && !view.filters.type && !view.filters.types.length && !hasBoxFilters()
      && isContentAllowed(located, getState().settings) && !combined.some(item => item.id === located.id)) {
    combined = [located, ...combined];
  }
  return view.filters.sort === 'name' ? sortBrowseByName(combined) : combined;
}

function filteredProviderOrPersonalItems(pool, context) {
  const revision = Number(view.catalogRevision) || 0;
  if (filteredCache.pool === pool && filteredCache.context === context) {
    if (filteredCache.revision === revision && filteredCache.poolLength === pool.length) {
      return filteredCache.items;
    }
    const appendOnly = filteredCache.revision >= (Number(view.catalogNonAppendRevision) || 0)
      && pool.length >= filteredCache.poolLength;
    if (appendOnly) {
      const appended = filterItems(pool.slice(filteredCache.poolLength));
      filteredCache.items.push(...appended);
      filteredCache.poolLength = pool.length;
      filteredCache.revision = revision;
      return filteredCache.items;
    }
  }
  filteredCache = {
    pool,
    poolLength: pool.length,
    context,
    revision,
    items: filterItems(pool),
  };
  return filteredCache.items;
}

/* ============ Cards grid + render window ============ */

// The window start the mounted cards were drawn for.
let lastRenderStart = 0;
let lastRenderHost = null;
let lastCollection = '';
let filterView = null;
let filterAnchor = null;
let pendingFilterRestore = null;
let lastRenderWasFiltered = false;
let stopCardAnchorRestore = null;

function hasBoxFilters() {
  if (isPersonalSource()) return false;
  const { country, language, yearMin, yearMax } = view.filters;
  return Boolean(country || language || yearMin != null || yearMax != null);
}

function hasClearableFilters() {
  if (isPersonalSource()) {
    const filters = personalFilters();
    return Boolean(
      (filters?.query || '').trim()
      || normalizePersonalTypes(filters?.type).length > 0
      || (view.activeSource === 'favorites' && filters?.category)
      || (view.activeSource === 'playlists' && view.playlistId),
    );
  }
  const browseTypes = normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web');
  return Boolean(
    hasBoxFilters()
    || (view.query || '').trim()
    || (view.lastQuery || '').trim()
    || (!view.filters.type && browseTypes.length > 0),
  );
}

export function clearLibraryFilters() {
  if (isPersonalSource()) {
    const filters = personalFilters();
    const narrowed = Boolean((filters?.query || '').trim() || normalizePersonalTypes(filters?.type).length > 0);
    if (filters) {
      filters.query = '';
      filters.type = [];
      if (view.activeSource === 'favorites') filters.category = '';
    }
    // A filtered playlist stays open: its search and type go first, and only
    // a further click on Clear filters leaves it for the list of playlists.
    if (view.activeSource === 'playlists' && !narrowed) view.playlistId = '';
    syncPersonalControls();
    renderResults();
    renderStatus();
    updateSentinelStatus();
    return;
  }
  const hadQuery = Boolean((view.query || '').trim() || (view.lastQuery || '').trim());
  view.filters.country = '';
  view.filters.language = '';
  view.filters.yearMin = null;
  view.filters.yearMax = null;
  view.filters.types = [];
  if (ui.countryInput) ui.countryInput.value = '';
  if (ui.languageInput) ui.languageInput.value = '';
  if (ui.yearMinInput) ui.yearMinInput.value = '';
  if (ui.yearMaxInput) ui.yearMaxInput.value = '';
  if (hadQuery) {
    view.query = '';
    if (ui.searchInput) ui.searchInput.value = '';
  }
  // The same order as typing in the search box: note the new filter state
  // against the cards still shown, and drop the Computer hits of the old search.
  syncFilterAnchor();
  updateComputerHits();
  if (hadQuery) {
    if (typeof ui.onClearCatalogQuery === 'function') {
      ui.onClearCatalogQuery();
      return;
    }
    view.lastQuery = '';
  }
  syncPersonalControls();
  renderResults();
  renderStatus();
  updateSentinelStatus();
}

function dropPendingFilterRestore() {
  pendingFilterRestore?.stopWatching();
  pendingFilterRestore = null;
}

/** Observe search input immediately, even when the catalog render is debounced. */
export function syncFilterAnchor() {
  const personal = isPersonalSource() ? personalFilters() : null;
  const scope = JSON.stringify([
    view.activeSource, view.playlistId, view.filters.type,
    !personal ? normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web') : null,
    !personal ? (view.filters.sort === 'name' ? 'name' : 'default') : null,
    personal?.type, personal?.category,
    view.activeSource === 'favorites' ? normalizeFavoritesSort(getState().settings.favoritesSort) : null,
  ]);
  const query = personal ? personal.query : view.query;
  const typed = hasBoxFilters() || Boolean(query?.trim());
  const context = JSON.stringify([
    scope, query, view.filters.country, view.filters.language, view.filters.yearMin, view.filters.yearMax,
    getState().settings.showExplicitContent === true,
  ]);
  if (filterView?.context !== context || filterView?.host !== ui.resultsHost) {
    stopCardAnchorRestore?.();
    dropPendingFilterRestore();
  }
  if (!filterView || filterView.host !== ui.resultsHost || filterView.scope !== scope) {
    filterAnchor = null;
    filterView = { host: ui.resultsHost, scope, typed, baseItems: null };
  } else if (typed !== filterView.typed) {
    filterView.typed = typed;
    if (typed) {
      const anchor = filterView.baseItems && captureCardAnchor();
      filterAnchor = anchor ? { anchor, order: filterView.baseItems.map(({ id }) => id), missing: false } : null;
    } else if (filterAnchor) {
      pendingFilterRestore = {
        ...filterAnchor, until: Date.now() + 2000, initial: true,
        stopWatching: watchScrollInput(filterAnchor.anchor.scroller, dropPendingFilterRestore),
      };
      filterAnchor = null;
    }
  }
  filterView.context = context;
}

function survivingNeighbour(order, id, items) {
  const oldIndex = order.indexOf(id);
  if (oldIndex < 0 || items.length === 0) return -1;
  const positions = new Map(items.map((item, index) => [item.id, index]));
  for (let distance = 1; distance < order.length; distance++) {
    const index = positions.get(order[oldIndex - distance]) ?? positions.get(order[oldIndex + distance]);
    if (index != null) return index;
  }
  return -1;
}

/** Read the mounted grid before its contents or width change. */
export function captureCardAnchor(itemId = null, { viewport = false } = {}) {
  const scroller = ui.resultsHost?.parentNode;
  const bounds = scroller?.getBoundingClientRect?.();
  if (!bounds) return null;
  const card = itemId ? mountedCard(itemId) : Array.from(ui.resultsHost.children).find((node) => {
    if (!node.dataset?.id) return false;
    const rect = node.getBoundingClientRect?.();
    return rect && rect.bottom > bounds.top && rect.top < bounds.bottom;
  });
  const rect = card?.getBoundingClientRect?.();
  return rect ? { id: card.dataset.id, offset: rect.top - (viewport ? 0 : bounds.top), scroller, viewport } : null;
}

function alignCardAnchor(anchor) {
  if (!anchor || anchor.scroller !== ui.resultsHost?.parentNode) return false;
  const rect = mountedCard(anchor.id)?.getBoundingClientRect?.();
  if (!rect) return false;
  const { scroller } = anchor;
  const delta = rect.top - (anchor.viewport ? 0 : scroller.getBoundingClientRect().top) - anchor.offset;
  if (Math.abs(delta) > 1) scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
  return true;
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function watchScrollInput(scroller, stop) {
  const keyTarget = scroller.ownerDocument || scroller;
  const onKey = (event) => {
    if (SCROLL_KEYS.has(event.key) && !event.target?.closest?.('input, textarea, select, [contenteditable]')) stop();
  };
  const onPointer = (event) => {
    if (event.target === scroller || event.button === 1) stop();
  };
  const passiveCapture = { passive: true, capture: true };
  scroller.addEventListener('wheel', stop, passiveCapture);
  scroller.addEventListener('touchmove', stop, passiveCapture);
  scroller.addEventListener('pointerdown', onPointer, passiveCapture);
  keyTarget.addEventListener('keydown', onKey, passiveCapture);
  return () => {
    scroller.removeEventListener('wheel', stop, passiveCapture);
    scroller.removeEventListener('touchmove', stop, passiveCapture);
    scroller.removeEventListener('pointerdown', onPointer, passiveCapture);
    keyTarget.removeEventListener('keydown', onKey, passiveCapture);
  };
}

/** Hold the offset through the first few layouts after a filter or pane change. */
export function restoreCardAnchor(anchor) {
  stopCardAnchorRestore?.();
  if (!anchor || anchor.scroller !== ui.resultsHost?.parentNode) return false;
  if (typeof requestAnimationFrame !== 'function') return alignCardAnchor(anchor);

  const grid = ui.resultsHost;
  const { scroller } = anchor;
  scroller.classList.add('is-restoring-anchor');
  if (!alignCardAnchor(anchor)) {
    scroller.classList.remove('is-restoring-anchor');
    return false;
  }

  let expectedScrollTop = scroller.scrollTop;
  let frame;
  const stop = () => {
    if (stopCardAnchorRestore !== stop) return;
    stopCardAnchorRestore = null;
    globalThis.cancelAnimationFrame?.(frame);
    for (const timer of timers) clearTimeout(timer);
    observer?.disconnect();
    stopWatchingInput();
    scroller.removeEventListener('scroll', onScroll);
    scroller.classList.remove('is-restoring-anchor');
  };
  const check = () => {
    if (stopCardAnchorRestore !== stop) return;
    if (grid.isConnected === false || grid !== ui.resultsHost || !alignCardAnchor(anchor)) {
      stop();
      return;
    }
    expectedScrollTop = scroller.scrollTop;
  };
  const onScroll = () => {
    // Native scrollbar drags can scroll without a pointer event reaching the page.
    // A smaller grid can also clamp a scroll we set, which the next check corrects.
    const maximum = scroller.scrollHeight - scroller.clientHeight;
    const expected = Math.min(expectedScrollTop, Math.max(0, maximum));
    if (Math.abs(scroller.scrollTop - expected) > 1) stop();
  };
  const stopWatchingInput = watchScrollInput(scroller, stop);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null;
  const timers = [setTimeout(check, 250), setTimeout(check, 600), setTimeout(stop, 1000)];
  stopCardAnchorRestore = stop;
  observer?.observe(grid);
  frame = requestAnimationFrame(() => {
    check();
    if (stopCardAnchorRestore === stop) frame = requestAnimationFrame(check);
  });
  return true;
}

/** Keep enough of the old video clearance to avoid clamping the scroll when
 * a smaller picture arrives or the player releases its reservation. */
export function bindLibraryVideoClearance(scroller) {
  const app = scroller?.closest?.('#app');
  if (!app || typeof MutationObserver !== 'function') return () => {};
  let reserved = 0;
  let actual = 0;
  // Scrolling only moves the point where a held clearance may be released, so
  // it compares against the length measured at the last app or size change.
  const apply = () => {
    if (reserved === actual) return;
    const lostSpace = reserved - actual;
    if (lostSpace > 0 && scroller.scrollTop > Math.max(0, scroller.scrollHeight - scroller.clientHeight - lostSpace)) return;
    reserved = actual;
    scroller.style.setProperty('--library-video-clearance', `${reserved}px`);
  };
  const sync = () => {
    // The computed scroll padding resolves the same length used by the CSS.
    actual = Math.ceil(parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0);
    apply();
  };
  const observer = new MutationObserver(sync);
  observer.observe(app, { attributes: true, attributeFilter: ['class', 'style', 'data-video-clearance'] });
  const layout = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
  layout?.observe(scroller);
  layout?.observe(ui.resultsHost);
  scroller.addEventListener('scroll', apply, { passive: true });
  sync();
  return () => {
    observer.disconnect();
    layout?.disconnect();
    scroller.removeEventListener('scroll', apply);
  };
}

function syncPersonalTypeChips(pool, filtered) {
  if (!isPersonalSource() || !ui.personalType) return;
  const { type } = personalFilters();
  if (view.activeSource === 'playlists' && !playlistsLoaded()) {
    pressTypeButton(ui.personalType, type);
    return;
  }
  const selected = normalizePersonalTypes(type);
  const typeTotal = (view.activeSource === 'favorites' ? PERSONAL_TYPES : PLAYLIST_TYPES).length;
  const items = selected.length && selected.length < typeTotal
    ? filterItems(pool, { ignorePersonalTypes: true }) : filtered;
  const counts = new Map([['', items.length]]);
  for (const item of items) {
    counts.set(item.type, (counts.get(item.type) || 0) + 1);
    if (isWebBookmarkItem(item)) counts.set('web', (counts.get('web') || 0) + 1);
  }
  pressTypeButton(ui.personalType, type, counts);
}

function syncBrowseTypeChips(pool, filtered) {
  if (isPersonalSource() || !ui.browseType || view.activeSource?.startsWith('type:')) return;
  const selected = normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web');
  const needsUnfiltered = selected.length > 0 && selected.length < PLAYLIST_TYPES.length;
  let items = filtered;
  if (needsUnfiltered) {
    const pub = filterItems(pool, { ignoreBrowseTypes: true });
    const local = pool === view.items && view.computerHits.length
      ? filterItems(view.computerHits, { ignoreBrowseTypes: true }) : [];
    items = local.length ? [...local, ...pub] : pub;
  }
  const counts = new Map([['', items.length]]);
  for (const item of items) {
    counts.set(item.type, (counts.get(item.type) || 0) + 1);
  }
  pressTypeButton(ui.browseType, selected, counts);
}

export function renderResults() {
  syncFilterAnchor();
  syncComputerSource();
  // Favorites is its own pool (kept in state)
  // and lives outside the regular accumulating view.items. This keeps a
  // visit to Favorites from polluting your browse pool, and means clearing
  // the search box doesn't wipe what you favorited.
  const pool = libraryPool();
  const filtered = filteredItemsForCurrentView(pool);
  syncPersonalTypeChips(pool, filtered);
  syncBrowseTypeChips(pool, filtered);
  const exportButton = view.activeSource === 'favorites' ? ui.favoritesExport
    : view.activeSource === 'playlists' ? ui.playlistExport : null;
  if (exportButton) {
    exportButton.disabled = !filtered.some((item) => item.__contentHidden !== true && !isLocalFileFavorite(item)
      && !isPlaceholderFavorite(item));
    exportButton.title = exportButton.disabled
      ? (filtered.some(isPlaceholderFavorite) ? 'Add a stream URL to export these favorites.' : 'No items match this view.')
      : 'Export the items shown';
  }
  updateFilterCount(filtered);
  syncBrokenNextVisibility();
  const collection = JSON.stringify([view.activeSource, view.playlistId]);
  const sameHost = ui.resultsHost === lastRenderHost;
  const sameCollection = sameHost && collection === lastCollection;
  lastRenderHost = ui.resultsHost;
  lastCollection = collection;
  const signature = JSON.stringify([
    collection, view.computerHits.length ? (view.query || '').trim() : '', view.lastQuery, view.filters.type,
    normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web'),
    view.filters.sort === 'name' ? 'name' : 'default',
    view.filters.country,
    isPersonalSource() ? personalFilters() : null,
    view.filters.language, view.filters.yearMin, view.filters.yearMax,
    getState().settings.showExplicitContent === true,
  ]);
  const signatureChanged = signature !== view.renderSignature;
  if (!sameCollection || !favoritesManualOrder()) clearFavoriteSelection();
  const ordered = favoritesManualOrder() ? filtered.filter((item) => !isLocalFileFavorite(item)) : [];
  shownFavoritePositions = new Map(ordered.map((item, index) => [item.id, index]));
  for (const id of favoriteSelection) {
    if (!shownFavoritePositions.has(id)) favoriteSelection.delete(id);
  }
  if (!shownFavoritePositions.has(selectionAnchor)) selectionAnchor = '';
  syncSelectionNote();
  if (favoriteDrag && (signatureChanged || !favoritesManualOrder()
      || [...favoriteDrag.ids].some((id) => !shownFavoritePositions.has(id)))) endFavoriteDrag(false);
  // The applied catalog query can lag behind the search box during debounce.
  const showingFiltered = hasBoxFilters() || Boolean((isPersonalSource()
    ? personalFilters().query : view.lastQuery)?.trim() || (view.computerHits.length && view.query?.trim()));
  const wasFiltered = lastRenderWasFiltered;
  lastRenderWasFiltered = showingFiltered;
  filterView.baseItems = showingFiltered ? null : filtered;

  const pending = pendingFilterRestore;
  const canRetry = pending && Date.now() <= pending.until;
  if (pending && !pending.initial && !canRetry) dropPendingFilterRestore();
  const clearing = !showingFiltered && pending?.initial;
  const retrying = !showingFiltered && !pending?.initial && canRetry;
  const filterIndex = filterAnchor ? filtered.findIndex((item) => item.id === filterAnchor.anchor.id) : -1;
  const filtering = filterAnchor && (signatureChanged || filterAnchor.missing !== (filterIndex < 0));
  let anchor = clearing || retrying ? pending.anchor : filtering ? filterAnchor.anchor
    : signatureChanged && sameCollection && !showingFiltered && !wasFiltered ? captureCardAnchor() : null;
  let anchorIndex = filtering ? filterIndex : anchor ? filtered.findIndex(({ id }) => id === anchor.id) : -1;
  const originalFound = anchorIndex >= 0;
  if (clearing && !originalFound) {
    anchorIndex = survivingNeighbour(pending.order, anchor.id, filtered);
    if (anchorIndex >= 0) anchor = { ...anchor, id: filtered[anchorIndex].id };
  }
  const resetWindow = signatureChanged || clearing || filtering || (retrying && originalFound);
  view.renderLimit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
  const limit = favoriteDrag?.limit ?? view.renderLimit;
  if (resetWindow) {
    view.renderSignature = signature;
    view.renderStart = anchorIndex < limit ? 0 : anchorIndex - Math.floor(limit / 3);
  }
  const maximumStart = Math.max(0, filtered.length - limit);
  view.renderStart = Math.max(0, Math.min(view.renderStart || 0, maximumStart));
  const visible = filtered.slice(view.renderStart, view.renderStart + limit);
  const windowMoved = view.renderStart !== lastRenderStart;
  lastRenderStart = view.renderStart;
  if (ui.windowBack) {
    ui.windowBack.style.display = view.renderStart > 0 ? 'inline-flex' : 'none';
    ui.windowBack.textContent = view.renderStart > 0
      ? `Show earlier items (currently ${view.renderStart + 1}-${view.renderStart + visible.length})`
      : 'Show earlier items';
  }
  const cards = ui.resultsHost.children;
  const outOfOrder = renderedIds.size > visible.length || Array.from(cards).some((card, i) => (
    card.dataset?.id && (card.dataset.id !== visible[i]?.id
      || Number(card.dataset.revision || 0) !== Number(visible[i]?.__revision || 0))
  ));
  const refreshAnchor = outOfOrder && sameCollection && !resetWindow && !windowMoved
    && !stopCardAnchorRestore && view.activeSource !== 'favorites' ? captureCardAnchor() : null;
  if (outOfOrder && (!sameCollection || !reconcileCardsInPlace(visible))) {
    thumbHydration.observer?.disconnect();
    thumbHydration.observer = null;
    thumbHydration.observerRoot = null;
    resetThumbnailHydrationScope();
    for (const card of cards) retireStationEq(card);
    ui.resultsHost.innerHTML = '';
    renderedIds.clear();
  }
  const restoreScroll = () => {
    const target = (anchorIndex >= 0 ? anchor : null) || refreshAnchor;
    const restored = clearing || (retrying && originalFound) ? restoreCardAnchor(target) : alignCardAnchor(target);
    if (!restored && sameHost && resetWindow && ui.resultsHost.parentNode) ui.resultsHost.parentNode.scrollTop = 0;
    if (filtering) filterAnchor.missing = !originalFound;
    if (clearing && !originalFound && canRetry) {
      pending.initial = false;
    } else if (clearing || (retrying && originalFound)) {
      dropPendingFilterRestore();
    }
  };

  if (visible.length === 0) {
    closeDetachedCategoryMenu();
    // Settled is judged on this view's own sources: the global loading flags
    // also cover background prefetch of every other source (and, during a
    // search, browse pages that have nothing to do with the results shown).
    const onlyHolds = viewWaitsOnlyOnHolds();
    // Every source this view still needs failed its quick retries and is now
    // asked again only every few minutes: say so instead of an empty page.
    const slowSources = onlyHolds ? [] : viewSlowRetrySources();
    if (isPersonalSource() || onlyHolds || slowSources.length > 0 || !viewHasPendingSources()) {
      // Hold notices explain the empty page only when nothing else is pending.
      const notices = onlyHolds ? currentSourceNotices() : [];
      const sourceOff = getState().settings.enabledSources[view.activeSource] === false;
      const title = sourceOff ? 'Source is off'
        : slowSources.length > 0 ? notAnsweringText(slowSources) : 'No matching items';
      const message = sourceOff ? 'Turn it on in Settings under Sources.'
        : slowSources.length > 0
        ? 'World Media tries again by itself every few minutes. Retry now, below, tries at once.'
        : notices.length > 0 ? notices.join(' ') : isPersonalSource()
        ? personalEmptyMessage() : view.query
        ? `Try a different search term, or pick a different source.`
        : `Type a search above, or browse a single source on the left.`;
      const canClear = !sourceOff && slowSources.length === 0 && notices.length === 0 && hasClearableFilters();
      const key = `${slowSources.length > 0 ? `${title} ${message}` : message}${canClear ? '|clear' : ''}`;
      // An empty view left over from another tab keeps its own message; replace it.
      if (ui.resultsHost.querySelector('.empty-state')?.getAttribute('data-message') !== key) {
        for (const card of ui.resultsHost.children) retireStationEq(card);
        ui.resultsHost.innerHTML = '';
        renderedIds.clear();
        const empty = el('div', { className: 'empty-state', attrs: { 'data-message': key } });
        empty.appendChild(el('h3', { text: title }));
        empty.appendChild(el('p', { text: message }));
        if (canClear) {
          empty.appendChild(el('button', {
            className: 'btn empty-state-clear',
            text: 'Clear filters',
            attrs: { type: 'button' },
            on: { click: () => clearLibraryFilters() },
          }));
        }
        ui.resultsHost.appendChild(empty);
      }
    } else {
      // Something for this view is still on its way (a first page, a search,
      // or loading again after a hold): no "No matching items" meanwhile.
      ui.resultsHost.querySelector('.empty-state')?.remove();
    }
    restoreScroll();
    return;
  }

  const stale = ui.resultsHost.querySelector('.empty-state');
  if (stale) stale.remove();
  const refocus = refreshChangedCards(visible);

  // Append only the items we haven't already mounted. Use a document
  // fragment so one reflow handles the whole batch.
  const frag = document.createDocumentFragment();
  for (const [index, it] of visible.entries()) {
    if (renderedIds.has(it.id)) continue;
    frag.appendChild(renderCard(it, { eagerArtwork: index < THUMBNAIL_EAGER_CARD_COUNT }));
    renderedIds.add(it.id);
  }
  if (frag.childNodes.length > 0) ui.resultsHost.appendChild(frag);
  if (view.activeSource === 'favorites') syncFavoriteTitles();
  syncFavoriteCategoryControls();
  syncFavoriteOrderControls(ordered);
  if (favoriteDrag) favoriteDrag.rows = null;
  syncDidNotPlayMarks();
  syncStreamLabels();
  refocus?.();
  restoreScroll();
}

/* ============ "Did not play last time" mark ============ */

let troubleMarkCount = 0;

/** Give a card the small "Did not play last time" mark when its station is
 *  one of the user's own (did-not-play-view.js) and its last start did not
 *  play, or take it off. The mark sits on the picture, inside the card's
 *  button, so a click on it plays the station as always; its sentence is the
 *  tooltip and the button's accessible description. */
function setCardTroubleMark(card) {
  const item = card?.__item;
  if (!item || !card.__thumb) return;
  const text = didNotPlayNote(item);
  let mark = card.__trouble || null;
  if (!text) {
    if (!mark) return;
    mark.remove();
    card.__trouble = null;
    setDescriptionReference(card.__open, mark.getAttribute('id'), false);
    card.classList?.remove?.('has-trouble');
    return;
  }
  if (!mark) {
    troubleMarkCount += 1;
    mark = el('span', {
      className: 'card-trouble',
      text: '!',
      attrs: { role: 'img', id: `card-trouble-${troubleMarkCount}` },
    });
    card.__thumb.appendChild(mark);
    card.__trouble = mark;
    card.classList?.add?.('has-trouble');
  }
  if (mark.getAttribute('aria-label') !== text) {
    mark.setAttribute('aria-label', text);
    mark.setAttribute('title', text);
  }
  setDescriptionReference(card.__open, mark.getAttribute('id'), true);
}

/** Bring the marks of every mounted card in line with the stored results.
 *  Only the marks change; the cards and their pictures are left alone. */
export function syncDidNotPlayMarks() {
  if (!ui.resultsHost?.children) return;
  for (const card of ui.resultsHost.children) {
    if (card.dataset?.id) setCardTroubleMark(card);
  }
}

/* ============ Stream format and bitrate ============ */

/** Update the stream label in its own row and in the card's tooltip. */
function setCardStream(card) {
  const item = card?.__item;
  if (!item || !card.__meta) return;
  const quality = stationStreamLabel(item);
  const title = item.__computerOffline ? COMPUTER_OFFLINE_TOOLTIP : item.title || 'Untitled';
  if (card.__streamShown && card.__streamShown.quality === quality && card.__streamShown.title === title) return;
  card.__streamShown = { quality, title };
  const streamLine = streamTooltipLine(quality);
  card.__quality?.remove();
  card.__quality = quality
    ? el('span', { className: 'card-quality', text: quality, attrs: { title: streamLine } })
    : null;
  if (card.__quality) card.__meta.appendChild(card.__quality);
  const tooltip = item.__computerOffline ? title : [title, streamLine].filter(Boolean).join('\n');
  card.__open?.setAttribute?.('title', tooltip);
  card.__titleNode?.setAttribute?.('title', tooltip);
}

function setBackupBadge(card, status = streamFailoverStatus()) {
  const index = card.__item?.__contentHidden ? null : lastPlayedStationAddress(card.__item);
  const trying = status?.state === 'trying' && status.index > 1
    && !card.__item?.__contentHidden && status.itemId === card.dataset.id;
  const label = trying ? 'Trying backup ' + status.index + '/' + status.total + '...' : index > 0 ? 'Backup ' + index : '';
  if (card.__backupLabel === label || !card.__thumb) return;
  card.__backupLabel = label;
  card.__backupBadge?.remove();
  card.__backupBadge = null;
  if (label) {
    card.__backupBadge = el('span', { className: 'card-backup', text: label,
      attrs: { title: trying ? label : `The main address did not start; playing from backup ${index}` } });
    card.__thumb.appendChild(card.__backupBadge);
  }
}

export function refreshFailoverBadge(status) {
  const card = mountedCard(status?.itemId || view.currentId);
  if (card) setBackupBadge(card, status);
}

/** Bring mounted cards' stream labels in line with what is remembered. */
export function syncStreamLabels() {
  if (!ui.resultsHost?.children) return;
  for (const card of ui.resultsHost.children) {
    if (!card.dataset?.id) continue;
    setCardStream(card);
    setBackupBadge(card);
  }
}

const typeList = new Intl.ListFormat('en', { type: 'disjunction' });

/** What an empty Favorites or My Playlists view says. */
function personalEmptyMessage() {
  const { type, category } = personalFilters();
  const labels = personalTypeFilterLabels(type).map((label) => label === 'TV' ? label : label.toLowerCase());
  const prefix = labels.length ? `${typeList.format(labels)} ` : '';
  if (view.activeSource === 'playlists') {
    const hint = 'Import a playlist above, or clear your filters.';
    return prefix ? `No ${prefix}channels match. ${hint}` : hint;
  }
  if (category === UNCATEGORIZED) {
    return `No uncategorized ${prefix}favorites match. Choose All categories, or clear your filters.`;
  }
  if (category && favoriteGroupsSnapshot().has(category)) {
    return `No ${prefix}favorites in this category match. Use the category button on a favorite to put it here, or clear your filters.`;
  }
  const hint = 'Star items to save them here, or clear your filters.';
  return prefix ? `No ${prefix}favorites match. ${hint}` : hint;
}

/** What a card shows, apart from artwork (see artworkIdentity). */
function cardContentKey(item) {
  return JSON.stringify([
    isPlaceholderFavorite(item), item.title || '', item.originalTitle || '', item.source || '', item.type || '', item.year || '', item.country || '',
    item.source === 'playlist' ? playlistBadgeName(item) : '',
    item.license || '', item.content_rating || '', item.__contentHidden === true, Number(item.__revision) || 0,
    item.__computerMissing === true, item.__computerOffline === true, isComputerItem(item) ? computerCardSubtitle(item) : '',
  ]);
}

/** The provider artwork a card stands for. Session relay URLs are left out:
 *  hydration swaps an item's own thumbnail for a relay (and blanks it while
 *  it works), which the card already handles without being rebuilt. */
function artworkIdentity(item) {
  if (item?.__contentHidden === true) return '';
  if (isComputerItem(item)) {
    const source = computerItemArtSource(item);
    return source ? `${source}|${item._extra?.computer?.artVer || ''}|${getComputerArtEpoch()}` : '';
  }
  // The user's own station picture stands in for the provider artwork;
  // a playlist default cover applies when the item has no own artwork (or its
  // remote logo fails), so a cover change redraws affected cards.
  const station = stationImageSourceFor(item);
  if (station) return station;
  const provider = canonicalArtworkUrl(item?._extra?.artworkUrl) || canonicalArtworkUrl(item?.thumbnail);
  const cover = playlistCoverSourceFor(item);
  if (provider) return cover ? `${provider}|${cover}` : provider;
  return cover || '';
}

function rememberShown(card, item) {
  card.__shown = { item, key: cardContentKey(item), artwork: artworkIdentity(item) };
}

/** True when a mounted card no longer matches its item: a new title, type,
 *  rating, other shown text, or different artwork (for example after a
 *  favorite's metadata was saved again without a new __revision). */
function cardIsStale(card, item) {
  const shown = card.__shown;
  if (!shown) return false;
  if (shown.key !== cardContentKey(item)) return true;
  const artwork = artworkIdentity(item);
  if (artwork === shown.artwork) return false;
  // A station picture added, changed, removed or failed: redraw this card.
  if (isStationImageSource(artwork) || isStationImageSource(shown.artwork)) return true;
  if (!artwork) {
    // Still artwork: a session relay image (its provider URL is not always
    // kept), or one a saved favorite will fetch again (needsArtwork).
    if (isArtworkRelayUrl(item.thumbnail) || item._extra?.needsArtwork === true) return false;
    // A card shows an image only once its lookup has finished, so without
    // one this is the brief blank of a lookup still running: nothing to drop.
    // With one, the artwork is really gone: redraw to the initials tile.
    return Boolean(card.__thumb?.querySelector?.('img'));
  }
  // The card's own item found its artwork; the card has already shown it.
  if (!shown.artwork && shown.item === item) {
    shown.artwork = artwork;
    return false;
  }
  return true;
}

/** Rebuild just the mounted cards whose item changed, in place. The others
 *  (and their loaded artwork) are left alone, but take the current item
 *  object, so opening, playing, starring and moving always act on it (a
 *  replacement can differ only in data the card does not show, such as its
 *  stream URL). Returns a function that puts focus back on the matching
 *  control of a rebuilt card, to be called once the move buttons are synced,
 *  or null. */
function refreshChangedCards(visible) {
  const host = ui.resultsHost;
  if (!host?.children || renderedIds.size === 0) return null;
  const canReplace = typeof host.insertBefore === 'function';
  const items = new Map(visible.map((item, index) => [item.id, { item, index }]));
  const focused = globalThis.document?.activeElement || null;
  let refocus = null;
  for (const card of [...host.children]) {
    const entry = items.get(card.dataset?.id);
    if (!entry) continue;
    if (card === favoriteDrag?.card || !canReplace || !cardIsStale(card, entry.item)) {
      card.__item = entry.item;
      stationEqControl(card, card, entry.item);
      continue;
    }
    const fresh = renderCard(entry.item, { eagerArtwork: entry.index < THUMBNAIL_EAGER_CARD_COUNT });
    let held = null;
    for (let node = focused; node; node = node.parentNode) if (node === card) { held = focused; break; }
    retireCardArtwork(card);
    host.insertBefore(fresh, card);
    card.remove();
    if (held) refocus = () => matchingControl(fresh, held)?.focus?.({ preventScroll: true });
  }
  return refocus;
}

/** The control in a rebuilt card that does what `old` did in the old card. */
function matchingControl(card, old) {
  const direction = old.getAttribute?.('data-move');
  if (direction) return card.__orderControls?.__buttons?.[direction] || null;
  if (old.className?.startsWith?.('card-star')) return card.__star || null;
  if (old.className?.startsWith?.('card-category')) return card.__categoryButton || null;
  if (old.className?.startsWith?.('card-eq')) {
    const badge = card.querySelector('.card-eq');
    if (badge && !badge.hidden) return badge;
  }
  return card.children?.[0] || null;
}

/** Bring the mounted cards in line with `visible` without rebuilding them:
 *  drop the cards no longer shown, create the missing ones, and move the rest
 *  into place (only the cards that are out of place move). Returns false,
 *  leaving the DOM untouched, when a full rebuild is needed instead. */
function reconcileCardsInPlace(visible) {
  const host = ui.resultsHost;
  if (typeof host?.insertBefore !== 'function') return false;
  const wanted = new Map(visible.map((item) => [item.id, item]));
  const cards = [...host.children];
  if (cards.some((card) => !card.dataset?.id)) return false;
  const scroller = host.parentNode;
  const scrollTop = scroller?.scrollTop;
  const focused = globalThis.document?.activeElement;
  const mounted = new Map();
  for (const card of cards) {
    if (wanted.has(card.dataset.id)) {
      mounted.set(card.dataset.id, card);
      continue;
    }
    retireCardArtwork(card);
    card.remove();
    renderedIds.delete(card.dataset.id);
  }
  for (const [index, item] of visible.entries()) {
    let card = mounted.get(item.id);
    if (!card) {
      card = renderCard(item, { eagerArtwork: index < THUMBNAIL_EAGER_CARD_COUNT });
      renderedIds.add(item.id);
    }
    const current = host.children[index] || null;
    if (current === card) continue;
    if (card.parentNode === host && host.moveBefore) host.moveBefore(card, current);
    else host.insertBefore(card, current);
  }
  if (typeof scrollTop === 'number' && scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop;
  // Moving a node in the DOM drops its focus; put it back on the same control.
  if (focused?.isConnected && globalThis.document.activeElement !== focused) {
    focused.focus?.({ preventScroll: true });
  }
  return true;
}

/* ============ Favorites category button ============ */

/** Give each mounted Favorites card its category button (see
 *  card-category.js), named after its current category, and take it off cards
 *  shown anywhere else. Like the move buttons this runs in every view, because
 *  a card reused from Favorites (same item, same place) must lose it there.
 *  The button goes in before the move buttons and the star, matching the
 *  layout from left to right. */
function syncFavoriteCategoryControls() {
  if (!ui.resultsHost?.children) return;
  const favorites = view.activeSource === 'favorites';
  const groups = favorites ? favoriteGroupsSnapshot() : null;
  for (const card of ui.resultsHost.children) {
    if (!card.dataset?.id) continue;
    let button = card.__categoryButton || null;
    if (!favorites) {
      if (button) {
        button.remove();
        card.__categoryButton = null;
        card.classList.remove('has-category-control');
      }
      continue;
    }
    const item = card.__item;
    if (!item) continue;
    if (!button) {
      button = buildCategoryButton(card, item);
      card.__categoryButton = button;
      const before = card.__orderControls || card.__star;
      if (before && typeof card.insertBefore === 'function') card.insertBefore(button, before);
      else card.appendChild(button);
      card.classList.add('has-category-control');
    }
    updateCategoryButton(button, item, groups);
  }
  closeDetachedCategoryMenu();
}

/* ============ Favorites "My order" controls ============ */

const MOVE_ACTIONS = [
  { direction: 'top', label: (title) => `Move ${title} to top`, tip: 'Move to top',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5h12M7 14l5-5 5 5M12 9v11"/></svg>' },
  { direction: 'up', label: (title) => `Move ${title} up`, tip: 'Move up',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>' },
  { direction: 'down', label: (title) => `Move ${title} down`, tip: 'Move down',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' },
  { direction: 'bottom', label: (title) => `Move ${title} to bottom`, tip: 'Move to bottom',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 19h12M7 10l5 5 5-5M12 15V4"/></svg>' },
];

/** True when Favorites cards offer the move buttons ("My order" only). */
export function favoritesManualOrder() {
  return view.activeSource === 'favorites'
    && normalizeFavoritesSort(getState().settings.favoritesSort) === FAVORITES_SORT_MANUAL;
}

const favoriteSelection = new Set();
let selectionAnchor = '';

function syncSelectionNote() {
  // base.css lifts the undo toast above the note; a class on <body> replaces a
  // :has() that was checked again after every change anywhere in the page.
  globalThis.document?.body?.classList?.toggle('has-favorite-selection', Boolean(ui.favoriteSelection) && favoriteSelection.size > 0);
  if (!ui.favoriteSelection) return;
  ui.favoriteSelection.hidden = favoriteSelection.size === 0;
  const text = favoriteSelection.size ? `${favoriteSelection.size} selected` : '';
  if (ui.favoriteSelectionCount.textContent !== text) ui.favoriteSelectionCount.textContent = text;
}

export function clearFavoriteSelection() {
  selectionAnchor = '';
  if (!favoriteSelection.size) return;
  favoriteSelection.clear();
  syncFavoriteSelection();
}

export function resetFavoriteReorder() {
  endFavoriteDrag(false);
  clearFavoriteSelection();
}

function syncFavoriteSelection() {
  syncSelectionNote();
  const moves = favoriteSelection.size ? favoriteGroupMoves([...shownFavoritePositions.keys()], favoriteSelection) : null;
  for (const card of ui.resultsHost?.children || []) {
    const id = card.dataset?.id;
    if (shownFavoritePositions.has(id)) syncCardSelection(card, id, moves);
  }
}

function syncCardSelection(card, id, moves) {
  const index = shownFavoritePositions.get(id);
  const selected = favoriteSelection.has(id);
  card.classList.toggle('is-reorder-selected', selected);
  setAttributeIfChanged(card, 'aria-selected', String(selected));
  if (selected) setAttributeIfChanged(card.__open, 'aria-description', 'Selected for moving');
  else card.__open?.removeAttribute('aria-description');
  const buttons = card.__orderControls?.__buttons;
  if (!buttons) return;
  const title = card.__item?.title || 'Untitled';
  for (const { direction, label } of MOVE_ACTIONS) {
    const forward = direction === 'down' || direction === 'bottom';
    const canMove = selected ? Boolean(moves?.[direction])
      : forward ? index < shownFavoritePositions.size - 1 : index > 0;
    setMoveEnabled(buttons[direction], canMove);
    setAttributeIfChanged(buttons[direction], 'aria-label', label(selected && favoriteSelection.size > 1 ? 'selected favorites' : title));
  }
}

/** Write an attribute only when its value differs. Every write is a DOM
 *  mutation, and this runs for each card on every selection change. */
function setAttributeIfChanged(node, name, value) {
  if (node && node.getAttribute?.(name) !== value) node.setAttribute(name, value);
}

function selectFavoriteCard(event, id) {
  const index = shownFavoritePositions.get(id);
  if (!favoritesManualOrder() || index === undefined) {
    clearFavoriteSelection();
    return false;
  }
  if (!event?.ctrlKey && !event?.shiftKey) {
    clearFavoriteSelection();
    selectionAnchor = id;
    return false;
  }
  const anchor = shownFavoritePositions.get(selectionAnchor);
  if (event.shiftKey) {
    if (!event.ctrlKey) favoriteSelection.clear();
    const start = Math.min(anchor ?? index, index);
    const end = Math.max(anchor ?? index, index);
    for (const [candidate, position] of shownFavoritePositions) {
      if (position >= start && position <= end) favoriteSelection.add(candidate);
    }
  } else if (favoriteSelection.has(id)) favoriteSelection.delete(id);
  else favoriteSelection.add(id);
  selectionAnchor = id;
  syncFavoriteSelection();
  return true;
}

function buildOrderControls(item, card) {
  const title = item.title || 'Untitled';
  const group = el('div', { className: 'card-order' });
  group.__buttons = {};
  for (const action of MOVE_ACTIONS) {
    const button = el('button', {
      className: 'card-order-btn',
      attrs: { type: 'button', 'data-move': action.direction, 'aria-label': action.label(title), title: action.tip },
      html: action.icon,
      on: { click: (event) => {
        event.stopPropagation();
        onMoveFavorite((card?.__item || item).id, action.direction, button);
      } },
    });
    group.__buttons[action.direction] = button;
    group.appendChild(button);
  }
  return group;
}

function setMoveEnabled(button, enabled) {
  if (!button) return;
  if (enabled) button.removeAttribute('aria-disabled');
  else setAttributeIfChanged(button, 'aria-disabled', 'true');
}

/* The nearest visible card marks an insertion point in "My order".
   The results pane also accepts drops in its padding and empty space. */

export const FAVORITE_DRAG_TYPE = 'application/x-worldmedia-favorite';
const boundDragScrollers = new WeakSet();
let favoriteDrag = null;
let shownFavoritePositions = new Map(); // id -> place in the shown order

function favoriteDropRows() {
  const rows = [];
  for (const card of ui.resultsHost.children) {
    if (!shownFavoritePositions.has(card.dataset.id)) continue;
    const { top, bottom, left, right } = card.getBoundingClientRect();
    const entry = { card, left, right };
    const row = rows.at(-1);
    if (row && Math.abs(top - row.top) <= 4) {
      row.cards.push(entry);
      row.top = Math.min(row.top, top);
      row.bottom = Math.max(row.bottom, bottom);
    } else rows.push({ top, bottom, cards: [entry] });
  }
  return rows;
}

function nearestFavoriteDrop(x, y) {
  if (!favoriteDrag.rows || favoriteDrag.scrollTop !== favoriteDrag.scroller.scrollTop) {
    favoriteDrag.scrollTop = favoriteDrag.scroller.scrollTop;
    favoriteDrag.rows = favoriteDropRows();
  }
  const { rows } = favoriteDrag;
  const first = rows[0];
  const last = rows.at(-1);
  if (!first) return {};
  if (y < first.top) return { card: first.cards[0].card, place: 'before' };
  if (y >= last.bottom) return { card: last.cards.at(-1).card, place: 'after' };

  // Split each gap halfway between its adjacent rows, then find the nearest
  // card across that row. In one column the card's top and bottom halves apply.
  const row = rows.find((entry, i) => !rows[i + 1] || y <= (entry.bottom + rows[i + 1].top) / 2);
  const cards = row.cards;
  if (first.cards.length === 1) {
    return { card: cards[0].card, place: y < (row.top + row.bottom) / 2 ? 'before' : 'after' };
  }
  const entry = cards.find((card, i) => !cards[i + 1] || x <= (card.right + cards[i + 1].left) / 2);
  return { card: entry.card, place: x < (entry.left + entry.right) / 2 ? 'before' : 'after' };
}

function dragCardOf(target) {
  const card = target?.closest?.('.card[data-id]');
  return card && ui.resultsHost?.contains?.(card) ? card : null;
}

/** True while one of this page's favorite cards is being dragged. A drag
 *  that carries files (a playlist dropped on the window) never is. */
function isFavoriteDrag(event) {
  return Boolean(favoriteDrag) && !isEqPresetDrag() && !carriesFiles(event?.dataTransfer);
}

function clearDropMark() {
  const marked = favoriteDrag?.marked;
  if (!marked) return;
  marked.classList.remove('drop-before', 'drop-after');
  favoriteDrag.marked = null;
  favoriteDrag.place = '';
}

function endFavoriteDrag(restoreWindow = true) {
  if (!favoriteDrag) return;
  clearDropMark();
  const { card, limit, scroller, stopScroll } = favoriteDrag;
  stopScroll?.();
  card.classList.remove('is-dragging');
  favoriteDrag = null;
  if (!restoreWindow || !limit) return;

  // Return to the bounded render window around the part of the list reached.
  const top = scroller.getBoundingClientRect().top;
  const anchor = [...ui.resultsHost.children].find((node) => node.getBoundingClientRect().bottom > top);
  const index = shownFavoritePositions.get(anchor?.dataset.id);
  const offset = anchor?.getBoundingClientRect().top;
  if (index !== undefined) view.renderStart = Math.max(0, index - Math.floor(view.renderLimit / 3));
  renderResults();
  const mounted = anchor && mountedCard(anchor.dataset.id);
  if (mounted) scroller.scrollTop += mounted.getBoundingClientRect().top - offset;
  updateSentinelStatus();
}

function canExtendFavoriteDrag(speed) {
  const start = view.renderStart;
  const limit = favoriteDrag.limit ?? view.renderLimit;
  return speed < 0 ? start > 0 : start + limit < shownFavoritePositions.size;
}

function extendFavoriteDrag(speed) {
  // Grow the mounted slice during the drag so the native source stays in the DOM.
  const { scroller } = favoriteDrag;
  const anchor = ui.resultsHost.children[0];
  const top = anchor.getBoundingClientRect().top;
  const start = view.renderStart;
  const limit = favoriteDrag.limit ?? view.renderLimit;
  if (speed < 0) view.renderStart = Math.max(0, start - RENDER_LIMIT_STEP);
  const added = speed < 0 ? start - view.renderStart
    : Math.min(RENDER_LIMIT_STEP, shownFavoritePositions.size - start - limit);
  favoriteDrag.limit = limit + added;
  renderResults();
  if (speed < 0) scroller.scrollTop += anchor.getBoundingClientRect().top - top;
}

function onFavoriteDragStart(event) {
  if (isEqPresetDrag() || carriesFiles(event.dataTransfer)) return;
  const card = dragCardOf(event.target);
  if (!card || card.getAttribute('draggable') !== 'true' || !favoritesManualOrder()) return;
  const id = (card.__item?.id) || card.dataset.id;
  endFavoriteDrag();
  const host = ui.resultsHost;
  const scroller = host.parentNode;
  const ids = favoriteSelection.has(id) ? new Set(favoriteSelection) : new Set([id]);
  favoriteDrag = { id, ids, card, marked: null, place: '', scroller, limit: null, rows: null };
  favoriteDrag.stopScroll = startReorderScroll(scroller, {
    refresh(point, target) {
      favoriteDrag.rows = null;
      if (scroller.contains(target)) markFavoriteDrop(point.x, point.y);
      else clearDropMark();
    },
    leave: clearDropMark,
    end: () => endFavoriteDrag(),
    canExtend: canExtendFavoriteDrag,
    extend: extendFavoriteDrag,
  });
  try {
    event.dataTransfer.setData(FAVORITE_DRAG_TYPE, id);
    event.dataTransfer.effectAllowed = 'move';
  } catch (_) { /* the drag still works inside the page */ }
  card.classList.add('is-dragging');
}

/* Accept both events so entering a child of the pane keeps the move cursor. */
function onFavoriteDragOver(event) {
  if (!isFavoriteDrag(event)) return; // files and anything else: not a reorder
  if (!favoritesManualOrder()) { clearDropMark(); return; }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  markFavoriteDrop(event.clientX, event.clientY);
}

function markFavoriteDrop(x, y) {
  const { card, place } = nearestFavoriteDrop(x, y);
  if (!card) { clearDropMark(); return; }
  if (favoriteDrag.marked === card && favoriteDrag.place === place) return;
  clearDropMark();
  card.classList.add(place === 'before' ? 'drop-before' : 'drop-after');
  favoriteDrag.marked = card;
  favoriteDrag.place = place;
}

function onFavoriteDragLeave(event) {
  if (favoriteDrag && event.relatedTarget && !favoriteDrag.scroller.contains(event.relatedTarget)) clearDropMark();
}

function onFavoriteDrop(event) {
  if (!isFavoriteDrag(event)) return;
  if (favoriteDrag.scrollTop !== favoriteDrag.scroller.scrollTop) favoriteDrag.rows = null;
  const { card, place } = nearestFavoriteDrop(event.clientX, event.clientY);
  const { id, ids, scroller } = favoriteDrag;
  const hadExpanded = Boolean(favoriteDrag.limit);
  const targetId = card?.dataset?.id || '';
  const scrollBefore = scroller.scrollTop;
  event.preventDefault();
  if (!card) {
    endFavoriteDrag(true);
    return;
  }
  const dropTargetTop = card.getBoundingClientRect().top;
  const prevRenderStart = view.renderStart;
  const anchor = hadExpanded
    ? [...ui.resultsHost.children].find((node) => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top)
    : null;
  const anchorTop = anchor?.getBoundingClientRect().top;
  endFavoriteDrag(false);
  const moved = onDropFavorite(id, targetId, place, ids);
  if (moved) {
    const droppedIndex = shownFavoritePositions.get(id);
    if (droppedIndex !== undefined
        && (droppedIndex < view.renderStart || droppedIndex >= view.renderStart + view.renderLimit)) {
      view.renderStart = Math.max(0, droppedIndex - Math.floor(view.renderLimit / 3));
      renderResults();
      updateSentinelStatus();
    }
    if (view.renderStart !== prevRenderStart) {
      const droppedCard = mountedCard(id);
      if (droppedCard) scroller.scrollTop += droppedCard.getBoundingClientRect().top - dropTargetTop;
    } else {
      scroller.scrollTop = scrollBefore;
    }
  } else if (hadExpanded) {
    const index = shownFavoritePositions.get(anchor?.dataset.id);
    if (index !== undefined) view.renderStart = Math.max(0, index - Math.floor(view.renderLimit / 3));
    renderResults();
    const mounted = anchor && mountedCard(anchor.dataset.id);
    if (mounted && anchorTop != null) scroller.scrollTop += mounted.getBoundingClientRect().top - anchorTop;
    updateSentinelStatus();
  }
}

function bindFavoriteDrag(scroller) {
  if (!scroller?.addEventListener || boundDragScrollers.has(scroller)) return;
  boundDragScrollers.add(scroller);
  scroller.addEventListener('dragstart', onFavoriteDragStart);
  scroller.addEventListener('dragenter', onFavoriteDragOver);
  scroller.addEventListener('dragover', onFavoriteDragOver);
  scroller.addEventListener('dragleave', onFavoriteDragLeave);
  scroller.addEventListener('drop', onFavoriteDrop);
  scroller.addEventListener('dragend', endFavoriteDrag);
}

export function onDropFavorite(itemId, targetId, place,
  ids = favoriteSelection.has(itemId) ? favoriteSelection : new Set([itemId])) {
  if (!favoritesManualOrder() || (place !== 'before' && place !== 'after')) return false;
  const order = filteredItemsForCurrentView(libraryPool()).map((item) => item.id);
  const at = order.indexOf(targetId);
  const shown = new Set(order);
  if (at < 0 || !shown.has(itemId)) return false;

  // The marked slot survives removal of the selected cards. If its card is
  // itself selected, anchor to an unselected card alongside that slot.
  if (ids.has(targetId)) {
    const next = order.slice(at + 1).find((id) => !ids.has(id));
    if (next) return moveFavoriteGroupTo(ids, next, 'before', shown);
    const previous = order.slice(0, at).findLast((id) => !ids.has(id));
    return previous ? moveFavoriteGroupTo(ids, previous, 'after', shown) : false;
  }
  return moveFavoriteGroupTo(ids, targetId, place, shown);
}

function setCardDraggable(card, draggable) {
  if (draggable) {
    if (card.getAttribute('draggable') !== 'true') card.setAttribute('draggable', 'true');
    card.classList.add('is-draggable');
  } else if (card.hasAttribute?.('draggable')) {
    card.removeAttribute('draggable');
    card.classList.remove('is-draggable', 'is-dragging', 'drop-before', 'drop-after');
  }
}

/** Add or remove each mounted card's move buttons for the current sort, and
 *  disable the ones that cannot move: up/top for the first item shown, down
 *  for the last. aria-disabled (not `disabled`) keeps a button focusable, so
 *  focus can stay on it after its card reaches the top or bottom. */
function syncFavoriteOrderControls(ordered) {
  if (!ui.resultsHost?.children) return;
  const positions = shownFavoritePositions;
  const moves = favoriteSelection.size ? favoriteGroupMoves([...positions.keys()], favoriteSelection) : null;
  const hideButtons = getState().settings?.hideFavoriteMoveButtons === true;
  if (favoritesManualOrder()) bindFavoriteDrag(ui.resultsHost.parentNode);
  for (const card of ui.resultsHost.children) {
    const id = card.dataset?.id;
    if (!id) continue;
    // Cards can be dragged into place in "My order" only.
    if (typeof card.setAttribute === 'function') setCardDraggable(card, positions.has(id));
    let controls = card.__orderControls || null;
    if (!positions.has(id)) {
      card.removeAttribute?.('aria-selected');
      card.__open?.removeAttribute('aria-description');
      card.classList.remove('is-reorder-selected');
      if (controls) {
        controls.remove();
        card.__orderControls = null;
        card.classList.remove('has-order-controls');
      }
      continue;
    }
    if (hideButtons) {
      if (controls) {
        controls.remove();
        card.__orderControls = null;
        card.classList.remove('has-order-controls');
      }
    } else if (!controls) {
      const item = ordered[positions.get(id)];
      if (!item) continue;
      controls = buildOrderControls(item, card);
      card.__orderControls = controls;
      const star = card.__star;
      if (star && typeof card.insertBefore === 'function') card.insertBefore(controls, star);
      else card.appendChild(controls);
      card.classList.add('has-order-controls');
    }
    syncCardSelection(card, id, moves);
  }
}

/** Keep the moved favorite inside the render window, so its card (and the
 *  button that was pressed) stays mounted after a move across the window edge. */
export function revealFilteredItem(itemId) {
  const filtered = filteredItemsForCurrentView(libraryPool());
  const index = filtered.findIndex((item) => item.id === itemId);
  if (index < 0) return;
  const limit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
  const start = view.renderStart || 0;
  if (index >= start && index < start + limit) return;
  view.renderStart = index < start ? index : Math.max(0, index - limit + 1);
  renderResults();
  updateSentinelStatus();
}

export function mountedCard(itemId) {
  const escape = globalThis.CSS?.escape;
  // A browser matches the attribute itself; reading each of the 300 cards from
  // script costs far more. Without CSS.escape the cards are walked instead.
  if (escape && typeof itemId === 'string' && ui.resultsHost?.querySelector) {
    return ui.resultsHost.querySelector(`:scope > .card[data-id="${escape(itemId)}"]`);
  }
  for (const card of ui.resultsHost?.children || []) {
    if (card.dataset?.id === itemId) return card;
  }
  return null;
}

/** A move button was pressed: move the favorite among the items the user can
 *  see, then keep focus on the same button of the same card. */
export function onMoveFavorite(itemId, direction, button = null) {
  if (button?.getAttribute?.('aria-disabled') === 'true' || !favoritesManualOrder()) return false;
  const visibleIds = filteredItemsForCurrentView(libraryPool()).map((item) => item.id);
  // The Library re-renders on the favorites-change event this sends.
  const changed = favoriteSelection.has(itemId)
    ? moveFavoriteGroup(favoriteSelection, direction, { visibleIds })
    : moveFavorite(itemId, direction, { visibleIds });
  if (!changed) return false;
  if (!mountedCard(itemId)) revealFilteredItem(itemId);
  const target = mountedCard(itemId)?.__orderControls?.__buttons?.[direction];
  if (target && globalThis.document?.activeElement !== target) target.focus?.({ preventScroll: true });
  // Up and down stay next to where they were. "Move to top" and "Move to
  // bottom" can leave the list behind, so bring the card (and the focused
  // button) just into view.
  if (direction === 'top' || direction === 'bottom') target?.scrollIntoView?.({ block: 'nearest' });
  return true;
}

/* ============ Sliding the render window ============ */

// Only RENDER_WINDOW_MAX cards stay mounted, so a long list is shown through a
// window that slides over it. A slide drops cards at one end and mounts others
// at the other; the card the user is looking at is pinned to the same screen
// pixel across it, so scrolling flows on as if every card were mounted.
//
// Each slide puts the user's card in the middle of the new window, which leaves
// about half a window of cards on both sides. A slide moves at least this many
// cards, and at most RENDER_LIMIT_STEP.
const WINDOW_SLIDE_MIN = 40;
// The window slides back while this much of the grid (px) is still hidden above
// the top of the viewport, so the earlier cards are mounted before they are seen.
const WINDOW_REWIND_ZONE_PX = 800;

// The scroll offset the last slide or scroll event left. Only upward travel
// from this offset (the user's own, not the correction a slide applies) can
// slide the window back, so the two edges can never hand the window to each
// other.
let settledScroll = { scroller: null, top: 0 };

function settleScroll(scroller) {
  settledScroll = { scroller, top: scroller.scrollTop };
}

/** The mounted cards inside the viewport with their screen position. A card
 *  counts only when the DOM still holds the item the filtered list has there. */
function viewportWindowCards(filtered, start, scroller) {
  const bounds = scroller?.getBoundingClientRect?.();
  const found = [];
  if (!bounds) return found;
  const middle = (bounds.top + bounds.bottom) / 2;
  const cards = ui.resultsHost.children;
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const id = card.dataset?.id;
    if (!id || filtered[start + i]?.id !== id) continue;
    const rect = card.getBoundingClientRect?.();
    if (!rect) continue;
    if (rect.top >= bounds.bottom) break; // the rest are below the viewport
    if (rect.bottom <= bounds.top) continue;
    found.push({ id, index: start + i, top: rect.top, away: Math.abs((rect.top + rect.bottom) / 2 - middle) });
  }
  return found;
}

function nearestToMiddle(cards) {
  let best = null;
  for (const entry of cards) if (!best || entry.away < best.away) best = entry;
  return best;
}

/** Move the window forward (direction > 0) or back (direction < 0) over the
 *  filtered list. Returns false when there is nowhere to move. */
function slideRenderWindow(direction) {
  if (favoriteDrag) return false;
  const filtered = filteredItemsForCurrentView(libraryPool());
  const limit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
  const start = view.renderStart || 0;
  const maxStart = Math.max(0, filtered.length - limit);
  if (direction > 0 ? start >= maxStart : start <= 0) return false;

  const scroller = ui.resultsHost?.parentNode;
  const seen = viewportWindowCards(filtered, start, scroller);
  const focus = nearestToMiddle(seen);
  const centred = focus ? focus.index - Math.floor(limit / 2) : null;
  let next;
  if (direction > 0) {
    // Without a card to hold on to (a hidden pane), take a whole step.
    const wanted = centred ?? start + RENDER_LIMIT_STEP;
    next = Math.max(start + WINDOW_SLIDE_MIN, Math.min(start + RENDER_LIMIT_STEP, wanted));
  } else {
    const wanted = centred ?? start - RENDER_LIMIT_STEP;
    next = Math.max(0, Math.min(start - WINDOW_SLIDE_MIN, Math.max(start - RENDER_LIMIT_STEP, wanted)));
  }
  view.renderStart = Math.min(maxStart, next);

  // Hold the card nearest the middle of the viewport that is still mounted.
  const anchor = nearestToMiddle(seen.filter(({ index }) => index >= view.renderStart
    && index < view.renderStart + limit));
  renderResults();
  const rect = anchor && mountedCard(anchor.id)?.getBoundingClientRect?.();
  if (rect && Math.abs(rect.top - anchor.top) > 0.5) scroller.scrollTop += rect.top - anchor.top;
  if (scroller) settleScroll(scroller);
  updateSentinelStatus();
  // The bottom sentinel only reports a change. When a tall viewport still has
  // it in range after a forward slide, ask again so the next slide follows.
  if (direction > 0 && view.infiniteObserver && ui.sentinel) {
    try {
      view.infiniteObserver.unobserve(ui.sentinel);
      view.infiniteObserver.observe(ui.sentinel);
    } catch (_) { /* the next scroll asks again */ }
  }
  return true;
}

/** Bump the render window so more cards mount. Called from the sentinel
 *  observer when the user scrolls near the current bottom of the list. The
 *  card in view stays where it is on screen; the new cards appear below it.
 *  Returns true if there were unrendered items to expose; the sentinel
 *  observer uses that to decide whether to also fetch more from upstream. */
export function expandRenderWindow() {
  return slideRenderWindow(1);
}

/** Slide the window back over earlier cards, holding the card in view where it
 *  is. Scrolling up does this by itself (onResultsScroll); the "Show earlier
 *  items" button is the same move for the keyboard. */
export function rewindRenderWindow() {
  return slideRenderWindow(-1);
}

/** The results scroller moved: when the user is scrolling up towards the first
 *  mounted card, slide the window back before they get there. */
export function onResultsScroll() {
  const scroller = ui.resultsHost?.parentNode;
  if (!scroller) return;
  const top = scroller.scrollTop;
  const before = settledScroll.scroller === scroller ? settledScroll.top : top;
  settledScroll = { scroller, top };
  if (top >= before || (view.renderStart || 0) <= 0 || favoriteDrag) return;
  const hidden = scroller.getBoundingClientRect().top - ui.resultsHost.getBoundingClientRect().top;
  if (hidden <= WINDOW_REWIND_ZONE_PX) slideRenderWindow(-1);
}

/** Wheeling up from the very top of a window that has earlier cards moves no
 *  scroll offset, so no scroll event follows: slide back on the wheel itself. */
export function onResultsWheel(event) {
  const scroller = ui.resultsHost?.parentNode;
  if (!scroller || !(event?.deltaY < 0) || scroller.scrollTop > 0) return;
  if ((view.renderStart || 0) > 0) slideRenderWindow(-1);
}

/* ============ Individual card ============ */

function retireCardArtwork(card) {
  retireStationEq(card);
  thumbHydration.observer?.unobserve?.(card);
  delete card.__thumbHydration;
  card.__artworkAbort?.abort();
}

function renderCard(item, opts = {}) {
  const sourceLabel = item.source === 'playlist' ? playlistBadgeName(item) : getSourceLabel(item.source);
  const needsUrl = isPlaceholderFavorite(item);
  const card = el('article', {
    className: 'card' + (needsUrl ? ' is-needs-url' : '') + (view.currentId === item.id ? ' is-playing' : '')
      + ((item.__computerMissing || item.__computerOffline) ? ' is-missing' : ''),
    attrs: {
      'data-id': item.id,
      ...(needsUrl && { 'data-needs-url': 'true' }),
      'data-revision': String(Number(item.__revision) || 0),
    },
  });
  const openButton = el('button', {
    className: 'card-open',
    attrs: {
      type: 'button',
      'aria-label': `Open ${item.title || 'Untitled'} from ${sourceLabel}${needsUrl ? ', needs URL' : ''}${item.__computerOffline ? ', not connected' : item.__computerMissing ? ', not found' : ''}`,
      // The whole name on hover anywhere on the card; on the card itself it
      // may end in an ellipsis.
      title: item.title || 'Untitled',
    },
    // card.__item, not `item`: a reused card is handed the current object.
    on: { click: (event) => {
      const current = card.__item || item;
      if (!selectFavoriteCard(event, current.id)) onCardClick(current, event);
    } },
  });
  card.__item = item;
  card.addEventListener('contextmenu', (event) => {
    if (event.defaultPrevented) return;
    const target = event.target;
    const button = target.closest?.('button');
    if ((button && button !== openButton) || target.closest?.(
      '.card-eq, .computer-eq, .card-cat-btn, .card-fav-btn, .card-category, .card-order, input, textarea, select, a',
    )) return;
    event.preventDefault();
    closeEqQuickMenu();
    closeCategoryMenu({ restoreFocus: false });
    openDetail(card.__item, { focus: true });
  });

  const thumb = el('div', { className: 'card-thumb' });
  const placeholder = el('div', { className: 'placeholder' });
  const initials = artworkInitials(item.title);
  if (initials) {
    placeholder.classList.add('has-initials');
    placeholder.appendChild(el('div', {
      className: 'ph-initials',
      text: initials,
      attrs: { 'aria-hidden': 'true', style: `--ph-hue: ${initialsHue(item.title)}` },
    }));
  } else {
    placeholder.innerHTML = sourceGlyph(item.type);
  }
  placeholder.appendChild(el('div', { className: 'ph-label', text: sourceLabel }));
  thumb.appendChild(placeholder);
  const star = el('button', {
    className: 'card-star' + (isFavorite(item.id) ? ' is-fav' : ''),
    attrs: {
      title: isFavorite(item.id) ? 'Remove from favorites' : 'Add to favorites',
      'aria-label': isFavorite(item.id) ? 'Remove from favorites' : 'Add to favorites',
      'aria-pressed': isFavorite(item.id) ? 'true' : 'false',
    },
    on: { click: (e) => { e.stopPropagation(); toggleFav(card.__item || item, star); } },
    html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>',
  });
  const previewPending = mountPictureDropPreview(thumb, item);
  card.__artworkAbort = new AbortController();
  const artworkOptions = {
    eager: opts.eagerArtwork === true || previewPending,
    signal: AbortSignal.any([getThumbnailHydrationSignal(), card.__artworkAbort.signal]),
  };
  insertThumbImage(thumb, item, null, artworkOptions);
  const ratingLabel = contentBadgeText(item);
  if (ratingLabel && item.__contentHidden !== true) {
    thumb.appendChild(el('span', {
      className: 'content-rating-badge', text: ratingLabel,
      attrs: { 'aria-label': 'Content rating: Explicit or NSFW' },
    }));
  }
  requestThumbnailHydration(card, item, thumb, star, artworkOptions);
  openButton.appendChild(thumb);

  const body = el('div', { className: 'card-body' });
  const titleNode = body.appendChild(el('div', {
    className: 'card-title',
    text: item.title || 'Untitled',
    attrs: { title: item.title || 'Untitled' },
  }));
  const subtitle = isComputerItem(item) ? computerCardSubtitle(item) : '';
  if (subtitle) body.appendChild(el('div', { className: 'card-subtitle', text: subtitle, attrs: { title: item.__computerOffline ? COMPUTER_OFFLINE_TOOLTIP : subtitle } }));
  const meta = el('div', { className: 'card-meta' });
  meta.appendChild(el('span', {
    className: needsUrl ? 'source-badge card-needs-url' : 'source-badge',
    text: needsUrl ? 'Needs URL' : sourceLabel,
    attrs: { title: sourceLabel },
  }));
  const facts = el('span', { className: 'card-facts' });
  if (item.year) facts.appendChild(el('span', {
    className: 'card-year',
    text: String(item.year),
  }));
  if (item.country) facts.appendChild(el('span', {
    className: 'card-country',
    text: item.country,
  }));
  if (facts.childElementCount > 0) meta.appendChild(facts);
  const license = shownLicense(item);
  if (license) meta.appendChild(el('span', { className: 'card-license', text: license, attrs: { title: license } }));
  body.appendChild(meta);
  openButton.appendChild(body);
  card.appendChild(openButton);
  card.appendChild(star);
  stationEqControl(card, card, item);
  // Favorites "My order" move buttons go in before the star (see
  // syncFavoriteOrderControls), so the tab order matches what is seen.
  card.__star = star;
  card.__thumb = thumb;
  setBackupBadge(card);
  card.__open = openButton;
  card.__meta = meta;
  card.__titleNode = titleNode;
  setCardStream(card);
  setCardTroubleMark(card);
  rememberShown(card, item);
  return card;
}

/** Give the playing mark to the card for `id` (to none when `id` is null).
 *  Only the cards that carry the mark now and the one that gets it are
 *  touched, so a click or a new track does not walk every mounted card. */
export function markPlayingCard(id) {
  const host = ui.resultsHost;
  if (!host) return;
  let marked = false;
  for (const old of host.querySelectorAll?.('.card.is-playing') || []) {
    const keep = id != null && old.dataset?.id === id;
    old.classList.toggle('is-playing', keep);
    marked ||= keep;
  }
  if (id != null && !marked) mountedCard(id)?.classList.add('is-playing');
}

function onCardClick(item, event) {
  if (isPlaceholderFavorite(item)) {
    openDetail(item, { focus: true, anchorCard: true, openerEvent: event });
    return;
  }
  if (!isComputerItem(item)) {
    view.currentId = item.id;
    markPlayingCard(item.id);
  }
  openDetail(item, { focus: true, anchorCard: true });
  if (item.__contentHidden === true) return;
  playLibraryItem(item).catch((err) => console.warn('play failed:', err));
}

function setStarState(btn, fav) {
  const label = fav ? 'Remove from favorites' : 'Add to favorites';
  btn.classList.toggle('is-fav', fav);
  btn.setAttribute('aria-pressed', fav ? 'true' : 'false');
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

function toggleFav(item, btn) {
  if (isFavorite(item.id)) {
    if (removeFavorite(item.id) === false) return;
    setStarState(btn, false);
  } else {
    if (addFavorite(item) === false) return;
    setStarState(btn, true);
  }
}

/** Bring the stars on the mounted cards in line with saved favorites. */
export function syncCardStars() {
  if (!ui.resultsHost?.querySelectorAll) return;
  const saved = new Set(getState().favorites.map((f) => f.id));
  for (const card of ui.resultsHost.querySelectorAll('.card')) {
    const star = card.querySelector?.('.card-star');
    if (star) setStarState(star, saved.has(card.dataset.id));
  }
}

function sourceGlyph(type) {
  const map = {
    radio: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 12a7 7 0 0 1 7-7M5 16a3 3 0 0 1 3-3M19 12a7 7 0 0 0-7-7M19 16a3 3 0 0 0-3-3"/><circle cx="12" cy="18" r="2"/></svg>',
    tv: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="13" rx="2"/><path d="M8 21h8"/></svg>',
    video: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>',
    audio: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>',
  };
  return map[type] || '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="9"/></svg>';
}

/* ============ Stable collection summary ============ */

/** Which sources contribute to the fixed summary at the top of the results
 *  area. This DOES respect the sidebar filter. Note this
 *  is different from `fetchSourcesAllEnabled` in chain.js, which always
 *  returns every enabled source regardless of the sidebar tab. */
export function effectiveStatusSources() {
  const all = SOURCES.filter((s) => getState().settings.enabledSources[s.id] !== false);
  if (view.activeSource === 'all') return all.map((s) => s.id);
  if (isPersonalSource()) return [];
  if (view.activeSource && view.activeSource.startsWith('type:')) {
    const t = view.activeSource.slice('type:'.length);
    return all.filter((s) => s.types.includes(t)).map((s) => s.id);
  }
  return all.some((source) => source.id === view.activeSource) ? [view.activeSource] : [];
}

export function setSourceStatus(sourceId, status) {
  view.sourceStatus.set(sourceId, status);
}

function statusBucket(status) {
  const finite = status?.state;
  const snapshot = status?.snapshot?.state;
  if (['rate-limited', 'retrying', 'error'].includes(finite)
      || ['stale', 'retrying'].includes(snapshot)) return 'waiting';
  // A finished search ('ready') is done for the results it shows.
  if (['complete', 'ready'].includes(finite)
      && !['live', 'loading', 'refreshing'].includes(snapshot)) return 'done';
  return 'collecting';
}

/**
 * True while something the current view shows is still on its way: a search
 * that has not answered, a browse page in flight, a browse first page not
 * answered yet, a browse retry the chain will make by itself, or a live
 * snapshot still loading for the first time. Explained holds, finished
 * searches (including failed ones), disabled, complete and exhausted sources
 * are not pending.
 */
export function viewHasPendingSources(sources = effectiveStatusSources(), now = Date.now()) {
  if (isPersonalSource()) return false;
  const searching = Boolean((view.lastQuery || '').trim());
  return sources.some((id) => {
    const status = view.sourceStatus.get(id);
    if (!status || isHeldStatus(status, now)) return false;
    if (!searching && ['retrying', 'rate-limited'].includes(status.state)) return true;
    return sourceIsLoading(id, status, searching);
  });
}

/** True while one of the view's own sources is fetching or still owes its
 *  first page: the "Loading more\u2026" spinner. Background prefetch of sources
 *  outside the view does not count; retries are shown by their own line. */
export function viewSourcesLoading(sources = effectiveStatusSources()) {
  if (isPersonalSource()) return false;
  const searching = Boolean((view.lastQuery || '').trim());
  return sources.some((id) => sourceIsLoading(id, view.sourceStatus.get(id), searching));
}

function sourceIsLoading(id, status, searching) {
  if (!status) return false;
  if (status.state === 'loading') return true;
  if (searching) return false;
  const snapshot = status.snapshot;
  if (['loading', 'refreshing'].includes(snapshot?.state) && !snapshot?.lastGoodAt) return true;
  if (status.state !== 'more') return false;
  const progress = view.sourceProgress?.get(id);
  return Boolean(progress && !progress.exhausted && !progress.error
    && progress.cursor == null && !(progress.loaded > 0));
}

/** A browse source whose quick retries are used up: it is asked again only
 *  every few minutes (progress.js slowRetryDelayMs) until it answers. */
export function isSlowRetryStatus(status) {
  return status?.state === 'retrying' && status.slow === true;
}

/** "LibriVox is not answering" / "2 sources are not answering". */
export function notAnsweringText(sourceIds) {
  if (sourceIds.length === 1) {
    const name = SOURCES.find((source) => source.id === sourceIds[0])?.displayName || 'This source';
    return `${name} is not answering`;
  }
  return `${sourceIds.length} sources are not answering`;
}

/**
 * The view's slow-retry sources when nothing else of the view is on its way:
 * every other source is finished, switched off, has nothing more, or is
 * waiting out a declared hold (which sends nothing either). Empty while
 * anything else is loading, during a search (the visible status then belongs
 * to the search) and in the personal views.
 */
export function viewSlowRetrySources(sources = effectiveStatusSources(), now = Date.now()) {
  if (isPersonalSource() || (view.lastQuery || '').trim()) return [];
  const slow = [];
  for (const id of sources) {
    const status = view.sourceStatus.get(id);
    if (isSlowRetryStatus(status)) {
      slow.push(id);
      continue;
    }
    if (status?.state === 'disabled' || view.exhausted?.has(id) || isHeldStatus(status, now)) continue;
    return [];
  }
  return slow;
}

/** Plain-language explanation for a waiting source, or '' when there is none
 *  (raw adapter errors stay in tooltips only). */
export function sourceNotice(status) {
  if (!['rate-limited', 'retrying', 'error'].includes(status?.state)) return '';
  return typeof status?.notice === 'string' ? status.notice : '';
}

/**
 * True when the current view still has sources to come and every one of them
 * is waiting out a declared, explained hold (see isHeldStatus), so
 * nothing for this view is loading and nothing will be requested until the
 * hold ends. Such a view is settled for the spinner and the empty page.
 */
export function viewWaitsOnlyOnHolds(sources = effectiveStatusSources(), now = Date.now()) {
  if (isPersonalSource()) return false;
  const searching = Boolean((view.lastQuery || '').trim());
  let held = 0;
  for (const id of sources) {
    const status = view.sourceStatus.get(id);
    if (isHeldStatus(status, now)) {
      held += 1;
      continue;
    }
    if (status?.state === 'disabled') continue;
    if (searching ? status?.state === 'ready' : view.exhausted?.has(id)) continue;
    return false;
  }
  return held > 0;
}

/** A source status waiting out a declared hold that the source explained in
 *  plain words (its adapter set a user message). It sends nothing until
 *  retryAt, so Retry now cannot help. A bare rate limit with no notice keeps
 *  the old behaviour: spinner, and Retry now still sends a request. */
function isHeldStatus(status, now = Date.now()) {
  return status?.state === 'rate-limited' && Number(status.retryAt) > now && Boolean(sourceNotice(status));
}

/** Notices for the sources the current view covers, without repeats. */
export function currentSourceNotices(sourceIds = effectiveStatusSources()) {
  const notices = sourceIds.map((id) => sourceNotice(view.sourceStatus.get(id))).filter(Boolean);
  return [...new Set(notices)];
}

function compactSourceStatus(status, disabled) {
  if (disabled) {
    return { text: 'Off', kind: 'off', title: 'Source disabled' };
  }
  if (status?.state === 'rate-limited') {
    return { text: 'Wait', kind: 'wait', title: sourceNotice(status) || 'Rate limited; retry scheduled' };
  }
  if (isSlowRetryStatus(status)) {
    const detail = sourceNotice(status) || status?.error || '';
    return {
      text: 'Wait',
      kind: 'wait',
      title: `Not answering; tried again every few minutes${detail ? ` (${detail})` : ''}`,
    };
  }
  if (['retrying', 'error'].includes(status?.state)) {
    return { text: 'Wait', kind: 'wait', title: sourceNotice(status) || status?.error || 'Retry scheduled' };
  }
  const snapshot = status?.snapshot;
  if (snapshot?.state === 'stale' || snapshot?.state === 'retrying') {
    return { text: 'Stale', kind: 'wait', title: snapshot.error || 'Snapshot retry scheduled' };
  }
  if (snapshot?.state === 'live') {
    return { text: 'Live', kind: 'live', title: 'Live snapshot' };
  }
  if (snapshot?.state === 'refreshing' && snapshot.lastGoodAt) {
    return { text: 'Live', kind: 'live', title: 'Live snapshot refreshing' };
  }
  if (['loading', 'refreshing'].includes(snapshot?.state)) {
    return { text: 'Sync', kind: 'pull', title: 'Loading live snapshot' };
  }
  if (status?.state === 'complete') {
    return { text: 'Done', kind: 'done', title: 'Source complete' };
  }
  if (status?.state === 'ready') {
    return { text: 'Done', kind: 'done', title: 'Search complete' };
  }
  return { text: 'Pull', kind: 'pull', title: 'Collecting' };
}

export function renderStatus() {
  if (!ui.statusHost) return;
  if (isPersonalSource()) {
    const summaryText = view.activeSource === 'favorites' ? 'Saved favorites' : 'Imported channels (stored locally; provider terms apply)';
    if (ui.statusHost.dataset.summary === summaryText) return;
    ui.statusHost.dataset.summary = summaryText;
    ui.statusHost.replaceChildren(el('span', {
      className: 'collection-summary collection-summary-favorites',
      text: summaryText,
    }));
    return;
  }
  const targets = effectiveStatusSources();
  const totals = { collecting: 0, waiting: 0, done: 0 };
  for (const id of targets) {
    totals[statusBucket(view.sourceStatus.get(id))] += 1;
  }
  const notice = currentSourceNotices(targets).join(' ');
  const summaryText = `Collecting ${totals.collecting} \u00b7 Waiting ${totals.waiting} \u00b7 Done ${totals.done}`
    + (notice ? ` \u00b7 ${notice}` : '');
  if (ui.statusHost.dataset.summary === summaryText) return;
  ui.statusHost.dataset.summary = summaryText;
  const summary = el('span', { className: 'collection-summary' });
  summary.appendChild(el('span', {
    className: 'collection-summary-part is-collecting', text: `Collecting ${totals.collecting}`,
  }));
  summary.appendChild(el('span', { className: 'collection-summary-separator', text: '\u00b7' }));
  summary.appendChild(el('span', {
    className: 'collection-summary-part is-waiting', text: `Waiting ${totals.waiting}`,
  }));
  summary.appendChild(el('span', { className: 'collection-summary-separator', text: '\u00b7' }));
  summary.appendChild(el('span', {
    className: 'collection-summary-part is-done', text: `Done ${totals.done}`,
  }));
  if (notice) {
    // A source said in plain words why it is waiting (for example a
    // provider-side block). Keep it on the always-visible summary line.
    summary.appendChild(el('span', { className: 'collection-summary-separator', text: '\u00b7' }));
    summary.appendChild(el('span', {
      className: 'collection-summary-notice', text: notice, attrs: { title: notice },
    }));
  }
  ui.statusHost.replaceChildren(summary);
}

/* ============ Sentinel status (bottom of results) ============ */

function updateTopSearchCount(total) {
  if (!ui.searchCount) return;
  const searching = !isPersonalSource() && Boolean((view.lastQuery || '').trim());
  if (!searching) {
    if (!ui.searchCount.hidden) ui.searchCount.hidden = true;
    if (ui.searchCount.textContent) ui.searchCount.textContent = '';
    return;
  }
  const sources = effectiveStatusSources();
  const searchLoading = sources.some((id) => view.sourceStatus.get(id)?.state === 'loading');
  const count = total.toLocaleString('en-US');
  const noun = total === 1 ? 'result' : 'results';
  const text = searchLoading
    ? (total > 0 ? `Searching\u2026 \u00b7 ${count} ${noun} so far` : 'Searching\u2026')
    : `${count} search ${noun}`;
  if (ui.searchCount.hidden) ui.searchCount.hidden = false;
  if (ui.searchCount.textContent !== text) ui.searchCount.textContent = text;
}

function updateFilterCount(items) {
  updateTopSearchCount(items.length);
  if (!ui.filterCount) return;
  const count = items.length.toLocaleString('en-US');
  const searching = !isPersonalSource() && Boolean((view.lastQuery || '').trim());
  let text = `${count} so far`;
  if (!viewSourcesLoading()) {
    if (searching) {
      text = `${count} result${items.length === 1 ? '' : 's'}`;
    } else {
      const browseTypes = normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web');
      const types = isPersonalSource() ? normalizePersonalTypes(personalFilters().type)
        : view.filters.type ? [view.filters.type]
        : browseTypes.length ? browseTypes
        : SOURCES.find(({ id }) => id === view.activeSource)?.types || [];
      const onlyType = types.length === 1 ? types[0] : items[0]?.type;
      const stationView = (onlyType === 'tv' || onlyType === 'radio')
        && (types.length === 1 || items.every(({ type }) => type === onlyType));
      const noun = stationView ? (onlyType === 'tv' ? 'channel' : 'station') : 'item';
      text = `${count} ${noun}${items.length === 1 ? '' : 's'}`;
    }
  }
  if (ui.filterCount.textContent !== text) ui.filterCount.textContent = text;
}

export function updateSentinelStatus() {
  if (!ui.sentinelStatus || !ui.sentinelButton) return;
  if (isPersonalSource()) {
    updateTopSearchCount(0);
    ui.sentinelStatus.textContent = '';
    ui.sentinelButton.style.display = 'none';
    return;
  }
  const total = filteredItemsForCurrentView(view.items).length;
  updateTopSearchCount(total);
  const sources = effectiveStatusSources();
  const exhausted = view.exhausted || new Set();
  const liveSources = sources.filter((id) => !exhausted.has(id));
  const retryingSources = sources.filter((id) => ['retrying', 'rate-limited'].includes(view.sourceStatus.get(id)?.state));
  const searching = Boolean((view.lastQuery || '').trim());
  const searchLoading = searching
    && sources.some((id) => view.sourceStatus.get(id)?.state === 'loading');
  if (searchLoading) {
    ui.sentinelStatus.textContent = 'Searching...';
    ui.sentinelButton.style.display = 'none';
  } else if (viewWaitsOnlyOnHolds(sources)) {
    // Every source this view still needs is waiting out a declared hold:
    // nothing is loading and Retry cannot help until it ends. The empty page
    // carries the message when there are no items; otherwise this line does.
    const notices = currentSourceNotices(sources);
    ui.sentinelStatus.textContent = total === 0
      ? ''
      : `${total} items${notices.length > 0 ? ` \u00b7 ${notices.join(' ')}` : ''}`;
    ui.sentinelButton.style.display = 'none';
  } else if (!searching && viewSourcesLoading(sources)) {
    ui.sentinelStatus.innerHTML = '<span class="spinner-inline"></span> Loading more\u2026';
    ui.sentinelButton.style.display = 'none';
  } else if (retryingSources.length > 0) {
    const notices = currentSourceNotices(retryingSources);
    // During a search the line keeps its plain wording: a browse status
    // restored under a search is not what the results shown wait for.
    const slowOnes = searching
      ? [] : retryingSources.filter((id) => isSlowRetryStatus(view.sourceStatus.get(id)));
    const waiting = slowOnes.length > 0 && slowOnes.length === retryingSources.length
      ? `${notAnsweringText(slowOnes)}; trying again every few minutes`
      : `${retryingSources.length} ${retryingSources.length === 1 ? 'source' : 'sources'} retrying`;
    ui.sentinelStatus.textContent = `${total} items \u00b7 ${waiting}`
      + (notices.length > 0 ? ` \u00b7 ${notices.join(' ')}` : '');
    ui.sentinelButton.textContent = 'Retry now';
    ui.sentinelButton.dataset.action = 'retry';
    ui.sentinelButton.dataset.restartExhausted = 'false';
    // Only offer Retry now when some retrying source is not inside a hold.
    const now = Date.now();
    const canRetry = retryingSources.some((id) => !isHeldStatus(view.sourceStatus.get(id), now));
    ui.sentinelButton.style.display = canRetry ? 'inline-flex' : 'none';
  } else if (searching) {
    ui.sentinelStatus.textContent = `${total} search ${total === 1 ? 'result' : 'results'} loaded`;
    ui.sentinelButton.style.display = 'none';
  } else if (sources.length > 0 && liveSources.length === 0) {
    ui.sentinelStatus.textContent = `All ${total} matching items loaded`;
    ui.sentinelButton.textContent = 'Check again';
    ui.sentinelButton.dataset.action = 'retry';
    ui.sentinelButton.dataset.restartExhausted = 'true';
    ui.sentinelButton.style.display = 'inline-flex';
  } else if (total > 0) {
    ui.sentinelStatus.textContent = `${total} matching items loaded \u00b7 more available`;
    ui.sentinelButton.style.display = 'none';
  } else {
    ui.sentinelStatus.textContent = '';
    ui.sentinelButton.style.display = 'none';
  }
}

/* ============ Sidebar counts ============ */

export function updateSidebarCounts() {
  const cum = view.cumulativeCounts;
  const settings = getState().settings;
  const enabled = new Set(SOURCES
    .filter((source) => settings.enabledSources[source.id] !== false)
    .map((source) => source.id));
  let totalAll = 0;
  for (const [id, count] of cum.entries()) {
    if (enabled.has(id)) totalAll += count;
  }
  const typeCounts = new Map();
  for (const id of enabled) {
    const sourceTypes = view.cumulativeSourceTypeCounts.get(id);
    if (!sourceTypes) continue;
    for (const [type, count] of sourceTypes) {
      typeCounts.set(type, (typeCounts.get(type) || 0) + count);
    }
  }

  totalAll += view.computerHits.length;
  for (const item of view.computerHits) typeCounts.set(item.type, (typeCounts.get(item.type) || 0) + 1);
  for (const li of ui.sidebar.querySelectorAll('.source-item')) {
    const id = li.dataset.source;
    const span = li.querySelector('[data-role="count"]');
    if (!span) continue;
    const isDirectSource = SOURCE_ID_SET.has(id);
    const isDisabled = isDirectSource && !enabled.has(id);
    let n = 0;
    if (id === 'all') n = totalAll;
    else if (id === 'favorites') {
      const { favorites } = getState();
      n = favorites.length;
      if (isComputerMediaLocked(settings)) {
        for (const item of favorites) if (isComputerItem(item)) n--;
      }
    } else if (id === 'playlists') n = getPlaylistItems().length;
    else if (id === 'computer') n = view.computerHits.length;
    else if (id.startsWith('type:')) n = typeCounts.get(id.slice('type:'.length)) || 0;
    else if (!isDisabled) n = cum.get(id) || 0;
    const countText = String(n);
    if (span.textContent !== countText) span.textContent = countText;

    const healthSpan = li.querySelector('[data-role="source-health"]');
    if (healthSpan) {
      const health = compactSourceStatus(view.sourceStatus.get(id), isDisabled);
      const signature = `${health.text}\u0000${health.kind}\u0000${health.title}`;
      if (healthSpan.dataset.signature !== signature) {
        healthSpan.dataset.signature = signature;
        healthSpan.textContent = health.text;
        healthSpan.className = `source-health is-${health.kind}`;
        healthSpan.title = health.title;
        healthSpan.setAttribute('aria-label', `${getSourceLabel(id)}: ${health.title}`);
        // With technical details off the label is hidden; keep the status
        // one hover away on the whole row.
        li.title = `${getSourceLabel(id)}: ${health.text} (${health.title})`;
      }
    }
  }
}
