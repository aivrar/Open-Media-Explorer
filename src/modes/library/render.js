/** Coordinate the Library grid, its render window and its empty state. */

import { retireStationEq } from './eq-pins.js';
import { getState, isLocalFileFavorite } from '../../lib/state.js';
import { isPlaceholderFavorite } from '../../lib/station-stream-addresses.js';
import { syncFavoriteTitles } from './favorite-titles.js';
import { closeDetachedCategoryMenu } from './card-category.js';
import { el } from './utils.js';
import { view, renderedIds, RENDER_LIMIT_INITIAL, RENDER_WINDOW_MAX, thumbHydration } from './state.js';
import { isPersonalSource, libraryPool, personalFilters } from './personal.js';
import { normalizePersonalTypes } from './personal-types.js';
import { pressTypeButton, syncPersonalControls } from './personal-controls.js';
import { resetThumbnailHydrationScope, THUMBNAIL_EAGER_CARD_COUNT } from './thumbnails.js';
import { syncBrokenNextVisibility } from '../../lib/player.js';
import { openDetail } from './detail.js';
import { syncComputerSource } from './sidebar.js';
import { ui } from './shell-refs.js';
import { createFavoriteReorder } from './favorite-reorder.js';
import {
  filteredItemsForCurrentView, hasClearableFilters, clearLibraryFilters as clearFilters, syncFilterAnchor,
  syncPersonalTypeChips, syncBrowseTypeChips, personalEmptyMessage, prepareFilterRestore, captureRefreshAnchor,
} from './filtering.js';
import {
  viewHasPendingSources, notAnsweringText, viewSlowRetrySources, viewWaitsOnlyOnHolds, currentSourceNotices,
  renderStatus, updateFilterCount, updateSentinelStatus,
} from './status.js';
import { createRenderWindow } from './windowing.js';
import { syncDidNotPlayMarks, syncStreamLabels, syncFavoriteCategoryControls, createCardRenderer } from './card.js';

export { favoritesManualOrder, FAVORITE_DRAG_TYPE, mountedCard } from './favorite-reorder.js';
export {
  filteredItemsForCurrentView, syncFilterAnchor, captureCardAnchor, restoreCardAnchor,
  bindLibraryVideoClearance,
} from './filtering.js';
export {
  effectiveStatusSources, setSourceStatus, viewHasPendingSources, viewSourcesLoading, isSlowRetryStatus,
  notAnsweringText, viewSlowRetrySources, sourceNotice, viewWaitsOnlyOnHolds, currentSourceNotices, renderStatus,
  updateSentinelStatus, updateSidebarCounts,
} from './status.js';
export {
  syncDidNotPlayMarks, refreshFailoverBadge, syncStreamLabels, markPlayingCard, syncCardStars,
} from './card.js';

// These handlers call back into the grid without importing the facade.
const reorder = createFavoriteReorder({ renderResults, updateSentinelStatus, filteredItemsForCurrentView });
const { clearFavoriteSelection, resetFavoriteReorder, onDropFavorite, onMoveFavorite, revealFilteredItem } = reorder;
const { renderCard, reconcileCardsInPlace, refreshChangedCards } = createCardRenderer({ openDetail, reorder });
const { expandRenderWindow, rewindRenderWindow, onResultsScroll, onResultsWheel } =
  createRenderWindow({ renderResults, isDragging: reorder.isDragging });

export {
  clearFavoriteSelection, resetFavoriteReorder, onDropFavorite, onMoveFavorite, revealFilteredItem,
  expandRenderWindow, rewindRenderWindow, onResultsScroll, onResultsWheel,
};

export function clearLibraryFilters() {
  clearFilters(() => {
    syncPersonalControls();
    renderResults();
    renderStatus();
    updateSentinelStatus();
  });
}

// The window start the mounted cards were drawn for.
let lastRenderStart = 0;
let lastRenderHost = null;
let lastCollection = '';

export function renderResults() {
  syncFilterAnchor();
  syncComputerSource();
  // Favorites is its own pool (kept in state)
  // and lives outside the regular accumulating view.items. This keeps a
  // visit to Favorites from polluting your browse pool, and means clearing
  // the search box doesn't wipe what you favorited.
  const pool = libraryPool();
  const filtered = filteredItemsForCurrentView(pool);
  syncPersonalTypeChips(pool, filtered, pressTypeButton);
  syncBrowseTypeChips(pool, filtered, pressTypeButton);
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
  const collection = view.activeSource === 'playlists' ? 'playlist:' + view.playlistId : view.activeSource;
  const sameHost = ui.resultsHost === lastRenderHost;
  const sameCollection = sameHost && collection === lastCollection;
  lastRenderHost = ui.resultsHost;
  lastCollection = collection;
  // Only filters that affect this collection can reset its virtual window.
  const filters = isPersonalSource() ? personalFilters() : [
    view.computerHits.length ? (view.query || '').trim() : '', view.lastQuery, view.filters.type,
    normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web'),
    view.filters.sort === 'name' ? 'name' : 'default',
    view.filters.country, view.filters.language, view.filters.yearMin, view.filters.yearMax,
  ];
  const signature = JSON.stringify([collection, filters, getState().settings.showExplicitContent === true]);
  const signatureChanged = signature !== view.renderSignature;
  const ordered = reorder.prepareFavoriteOrder(filtered, sameCollection, signatureChanged);
  const { resetWindow, anchorIndex, restoreScroll } = prepareFilterRestore(filtered, {
    signatureChanged, sameCollection, sameHost,
  });
  view.renderLimit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
  const limit = reorder.dragLimit ?? view.renderLimit;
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
  const refreshAnchor = outOfOrder && sameCollection && !resetWindow && !windowMoved ? captureRefreshAnchor() : null;
  if (outOfOrder && (!sameCollection || !reconcileCardsInPlace(visible))) {
    thumbHydration.observer?.disconnect();
    thumbHydration.observer = null;
    thumbHydration.observerRoot = null;
    resetThumbnailHydrationScope();
    for (const card of cards) retireStationEq(card);
    ui.resultsHost.innerHTML = '';
    renderedIds.clear();
  }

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
        ? personalEmptyMessage() : view.lockedSource
        ? `Try another search for ${view.lockedSource === 'type:radio' ? 'radio stations' : 'TV channels'}, or adjust the filters above.`
        : view.query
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
    restoreScroll(refreshAnchor);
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
  reorder.syncFavoriteOrderControls(ordered);
  reorder.invalidateDropRows();
  syncDidNotPlayMarks();
  syncStreamLabels();
  refocus?.();
  restoreScroll(refreshAnchor);
}
