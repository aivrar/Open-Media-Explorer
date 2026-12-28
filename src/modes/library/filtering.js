import { getState } from '../../lib/state.js';
import { normalizeFavoritesSort } from '../../lib/favorites-order.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { favoriteGroupsSnapshot, UNCATEGORIZED } from '../../lib/favorite-groups.js';
import { SOURCES } from '../../lib/sources.js';
import { isComputerMediaLocked } from '../../lib/computer-lock.js';
import { view } from './state.js';
import { filterItems } from './filter.js';
import { isPersonalSource, personalFilters } from './personal.js';
import { normalizePersonalTypes, personalTypeFilterLabels, PERSONAL_TYPES, PLAYLIST_TYPES } from './personal-types.js';
import { playlistsLoaded } from '../../lib/playlists.js';
import { updateComputerHits } from './computer.js';
import { isContentAllowed } from '../../lib/content-rating.js';
import { ui } from './shell-refs.js';
import { mountedCard } from './favorite-reorder.js';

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
  if (located && !(view.query || '').trim() && (!view.filters.type || (view.lockedSource && view.filters.type === located.type))
      && !view.filters.types.length && !hasBoxFilters()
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

export function hasClearableFilters() {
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

export function clearLibraryFilters(refreshControls) {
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
    refreshControls();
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
  refreshControls();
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

export function syncPersonalTypeChips(pool, filtered, pressTypeButton) {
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

export function syncBrowseTypeChips(pool, filtered, pressTypeButton) {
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

const typeList = new Intl.ListFormat('en', { type: 'disjunction' });

/** What an empty Favorites or My Playlists view says. */
export function personalEmptyMessage() {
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

// Resolve the old anchor against the new order before mounting, then restore
// its screen position once the new cards and their controls are in place.
export function prepareFilterRestore(filtered, { signatureChanged, sameCollection, sameHost }) {
  // The applied catalog query can lag behind the search box during debounce.
  const showingFiltered = isPersonalSource() ? Boolean(personalFilters().query?.trim())
    : hasBoxFilters() || Boolean(view.lastQuery?.trim() || (view.computerHits.length && view.query?.trim()));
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

  function restoreScroll(refreshAnchor) {
    const target = (anchorIndex >= 0 ? anchor : null) || refreshAnchor;
    const restored = clearing || (retrying && originalFound) ? restoreCardAnchor(target) : alignCardAnchor(target);
    if (!restored && sameHost && resetWindow && ui.resultsHost.parentNode) ui.resultsHost.parentNode.scrollTop = 0;
    if (filtering) filterAnchor.missing = !originalFound;
    if (clearing && !originalFound && canRetry) {
      pending.initial = false;
    } else if (clearing || (retrying && originalFound)) {
      dropPendingFilterRestore();
    }
  }
  return { resetWindow, anchorIndex, restoreScroll };
}

export function captureRefreshAnchor() {
  return !stopCardAnchorRestore && view.activeSource !== 'favorites' ? captureCardAnchor() : null;
}
