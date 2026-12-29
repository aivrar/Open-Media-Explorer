/**
 * Library mode - public entry point.
 *
 * The mode is split across several files in this directory:
 *   utils.js        - el() DOM helper
 *   state.js        - view singleton + constants + addItems
 *   shell-refs.js   - shared `ui` DOM-element registry
 *   filter.js       - pure functions deciding what to show
 *   thumbnails.js   - lazy artwork hydration
 *   render.js       - cards grid + stable summary + sentinel/sidebar statuses
 *   detail.js       - right-side detail panel
 *   sidebar.js      - the source-list sidebar + selectSource handler
 *   chain.js        - fetch orchestration (runSearch, loadMore, sentinel hook)
 *   shell.js        - top-level layout (sidebar + search bar + results + sentinel)
 *   index.js        - this file: mount/teardown lifecycle, state subscriptions
 *
 * The chain pulls from EVERY enabled source independent of the active
 * sidebar tab; sidebar / search / filter chips are all display filters
 * applied at render time over the single accumulating pool.
 */

import { emit, subscribe, getState } from '../../lib/state.js';
import { registerBrokenNextProvider } from '../../lib/player.js';
import { subscribeComputerLibrary, getComputerLibrary } from '../../lib/computer-library.js';
import { appDialogOpen } from '../../lib/keyboard-overlays.js';
import { COMPUTER_LOCK_EVENT, isComputerMediaLocked } from '../../lib/computer-lock.js';
import { isComputerItem } from '../../lib/item-model.js';
import { view, renderedIds, thumbHydration, RENDER_LIMIT_INITIAL } from './state.js';
import { buildShell, disconnectShellObservers } from './shell.js';
import {
  runSearch, reconcileEnabledSources, pauseCatalogWork, resumeCatalogWork, syncSnapshotVisibility,
  reconcileContentPreference, focusViewSources, hasPendingCatalogQuery,
} from './chain.js';
import {
  renderResults, renderStatus, updateSidebarCounts, updateSentinelStatus, syncCardStars, syncDidNotPlayMarks,
  syncStreamLabels, filteredItemsForCurrentView, bindLibraryVideoClearance, clearFavoriteSelection, resetFavoriteReorder,
  markPlayingCard, refreshFailoverBadge, clearLibraryFilters, mountedCard, revealFilteredItem, effectiveStatusSources,
} from './render.js';
import { cancelThumbnailHydration, resetThumbnailHydrationScope } from './thumbnails.js';
import {
  openDetail, closeDetail, getRestorableDetailItem, refreshDetailArtwork, refreshDetailPictureControls, refreshDetailPlaceholder,
  refreshDetailTrouble, refreshDetailQuality, refreshDetailPlaylistName,
} from './detail.js';
import { movedComputerDetail, nextPlayableLibraryItem, playLibraryItem, updateComputerHits } from './computer.js';
import { isPersonalSource, libraryPool } from './personal.js';
import { getPlaylistItems } from '../../lib/playlists.js';
import {
  clearPersonalControls, ensurePlaylistsLoaded, syncFavoritesActions, syncFavoritesSort, syncPersonalControls,
} from './personal-controls.js';
import { ui } from './shell-refs.js';
import { selectSource, syncSidebarSources } from './sidebar.js';
import { syncFavoriteCategories } from './favorite-categories.js';
import { closeCategoryMenu } from './card-category.js';
import { REMOVED_CHANGE } from '../../lib/removed-favorites.js';
import { FAVORITE_GROUPS_EVENT } from '../../lib/favorite-groups.js';
import { onStationImagesChange, warmPlaylistCoverKeys } from '../../lib/station-images.js';
import { onDidNotPlayChange } from '../../lib/did-not-play.js';
import { onPlayedStreamChange } from '../../lib/played-streams.js';
import { mountFavoriteTitles } from './favorite-titles.js';
import { bindCollectionEqMenus } from './eq-pins.js';

const subs = [];
const catalogModes = new Set(['library', 'radio', 'tv']);
// Keep the applied query (lastQuery), catalog pool and scheduler on the shared
// view. Each shell owns its search box, filters and position within the grid.
const places = new Map();

function capturePlace() {
  const { activeSource, filters, detailItemId, locatedStation, query, renderLimit, renderStart, renderSignature } = view;
  return {
    activeSource, filters: { ...filters, types: [...filters.types] }, detailItemId, locatedStation, query,
    renderLimit, renderStart, renderSignature, scrollTop: ui.resultsHost?.parentNode?.scrollTop || 0,
  };
}

function restorePlace(surfaceMode, lockedSource) {
  if (!places.has('library')) places.set('library', capturePlace());
  const { scrollTop, ...place } = places.get(surfaceMode) || {
    filters: { type: '', types: [], country: '', language: '', yearMin: null, yearMax: null, sort: 'default' },
    query: '', locatedStation: null, detailItemId: null,
    renderLimit: RENDER_LIMIT_INITIAL, renderStart: 0, renderSignature: '', scrollTop: 0,
  };
  Object.assign(view, place, { surfaceMode, lockedSource });
  if (lockedSource) {
    view.activeSource = lockedSource;
    view.filters.type = lockedSource.slice('type:'.length);
  } else chooseLibraryStartTab();
  return scrollTop;
}

// The settings the grid, the sidebar and the detail panel are drawn from.
// A dedicated destination can change without any built-in tab changing.
const LIBRARY_SETTING_KEYS = new Set([
  'enabledSources', 'showExplicitContent', 'favoritesSort', 'libraryCardSize',
  'hideFavoriteMoveButtons', 'showTechnicalDetails', 'tabsShown', 'uiLayout', 'computerMediaLock',
]);

function tearDown(keepCatalog = false) {
  places.set(view.surfaceMode, capturePlace());
  resetFavoriteReorder();
  if (keepCatalog) {
    // Cancel the old input's debounce, but let the next shell inherit the
    // same scheduler generation, including any unfinished first pages.
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    queueMicrotask(() => {
      if (!subs.length) pauseCatalogWork();
    });
  } else pauseCatalogWork();
  while (subs.length) {
    const off = subs.pop();
    try { off(); } catch (_) {}
  }
  if (thumbHydration.observer) {
    try { thumbHydration.observer.disconnect(); } catch (_) {}
    thumbHydration.observer = null;
    thumbHydration.observerRoot = null;
  }
  cancelThumbnailHydration();
  closeCategoryMenu({ restoreFocus: false });
  disconnectShellObservers();
  clearPersonalControls();
  if (view.infiniteObserver) {
    try { view.infiniteObserver.disconnect(); } catch (_) {}
    view.infiniteObserver = null;
  }
  // The panel DOM belongs to the outgoing Library shell, but its selected
  // item belongs to the session. Preserve that identity so returning to
  // Library can rebuild the same panel.
  closeDetail({ preserveSelection: true });
  if (keepCatalog || view.lockedSource) ui.root?.remove();
}

export function nextBrokenItem(item = getState().currentItem) {
  if (getState().mode !== view.surfaceMode) return null;
  const activeId = item?.id || view.currentId || null;
  const next = nextPlayableLibraryItem(filteredItemsForCurrentView(libraryPool()), activeId);
  if (!next || (activeId && next.id === activeId)) return null;
  return next;
}

/** Skip to the next item from the current pool. Used by the player's
 *  "Try next" button when a stream fails. */
function tryNext() {
  const next = nextBrokenItem();
  if (!next) return;
  view.currentId = next.id;
  markPlayingCard(view.currentId);
  openDetail(next);
  playLibraryItem(next).catch(() => {});
}

// Use the same selection and window shift as a sidebar click and a favorite move.
export function locateStation({ item, source, playlistId }) {
  if (view.lockedSource && item.type !== view.filters.type) return;
  if (isComputerItem(item) && isComputerMediaLocked(getState().settings)) return;
  const personal = view.personalFilters[source];
  if (playlistId) view.playlistId = playlistId;
  const target = !personal && getState().settings.enabledSources[source] === false ? 'all' : source;
  selectSource(target);
  if (personal && !filteredItemsForCurrentView(libraryPool()).some(entry => entry.id === item.id)) {
    Object.assign(personal, { query: '', type: [] });
    if (source === 'favorites') personal.category = '';
    syncPersonalControls();
    renderResults();
    renderStatus();
    updateSentinelStatus();
  } else if (!personal && !filteredItemsForCurrentView().some(entry => entry.id === item.id)) {
    clearLibraryFilters();
    view.locatedStation = item;
    renderResults();
    updateSentinelStatus();
  }
  revealFilteredItem(item.id);
  const card = mountedCard(item.id);
  if (card) {
    markPlayingCard(item.id);
    card.__open.focus({ preventScroll: true });
  }
  // At this width the detail panel covers the card until it closes.
  const overlaysCard = globalThis.matchMedia?.('(max-width: 980px)').matches === true;
  openDetail(card?.__item || item, { focus: !card || overlaysCard });
  card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

let startTabChosen = false;

// Drops and Browser shortcuts target Library even while Radio or TV is mounted.
function showPersonalSource(source) {
  startTabChosen = true;
  if (subs.length && !view.lockedSource) {
    selectSource(source);
    return;
  }
  const place = places.get('library') || capturePlace();
  places.set('library', {
    ...place, activeSource: source, filters: { ...place.filters, type: '' },
    detailItemId: null, locatedStation: null, renderStart: 0, scrollTop: 0,
  });
}

export function showMyPlaylists() {
  showPersonalSource('playlists');
}

/** Make Favorites the Library tab (optionally filtered to one Favorites list). */
export function showFavorites(groupId = '') {
  view.personalFilters.favorites.category = String(groupId || '');
  view.personalFilters.favorites.type = [];
  view.personalFilters.favorites.query = '';
  showPersonalSource('favorites');
}

/** Choose Favorites only on the first visit to Library in this session. */
export function chooseLibraryStartTab(favoriteCount = getState().favorites.length) {
  if (startTabChosen) return;
  startTabChosen = true;
  if (view.activeSource === 'all' && favoriteCount > 0) {
    view.activeSource = 'favorites';
    view.filters.type = '';
    emit('computer-library-needed');
  }
}

// Marker for cache-bust verification (build id changes whenever this string
// changes, so the WebView2 has to fetch a fresh bundle on next launch).
  // build-id: 2026-11-08-favorites-first
export function renderLibrary(host, { showInComputer, surfaceMode = 'library', lockedSource = null } = {}) {
  console.info('[library] build 2026-11-08-favorites-first loaded');
  if (subs.length) tearDown(view.surfaceMode !== surfaceMode || Boolean(lockedSource));
  const continuing = view.catalogActive;
  resetThumbnailHydrationScope();
  const scrollTop = restorePlace(surfaceMode, lockedSource);
  host.appendChild(buildShell());
  subs.push(bindCollectionEqMenus(ui.root));
  subs.push(bindLibraryVideoClearance(ui.resultsHost.parentNode));
  const onLibraryKey = (event) => {
    if (event.key === '/' && !event.defaultPrevented && !event.isComposing && !event.repeat
        && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      const target = document.activeElement || event.target;
      if (target?.isContentEditable || target?.closest?.('input, textarea, select, [role="textbox"]')
          || appDialogOpen(document) || !ui.searchInput || ui.searchInput.closest?.('[hidden]')) return;
      event.preventDefault();
      ui.searchInput.focus();
      return;
    }
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // Capture runs before the layout panel can consume its own Escape.
    if (event.target?.closest?.('.layout-popover, #layout-editor-bar')) return;
    clearFavoriteSelection();
  };
  document.addEventListener('keydown', onLibraryKey, true);
  subs.push(() => document.removeEventListener('keydown', onLibraryKey, true));
  ui.showInComputer = showInComputer;
  subs.push(mountFavoriteTitles(ui.resultsHost, ui.favoriteTitles));

  // buildShell() created a fresh resultsHost - so any ids we tracked as
  // "mounted" from a previous visit no longer have a real card in the DOM.
  renderedIds.clear();
  if (continuing) syncSnapshotVisibility();
  else resumeCatalogWork();
  reconcileEnabledSources();
  let snapshot = getComputerLibrary();
  view.currentId = getState().currentItem?.id || null;
  let computerLocked;
  function syncComputerAccess() {
    computerLocked = isComputerMediaLocked(getState().settings);
    updateComputerHits(snapshot);
    syncFavoriteCategories();
    // A selection can also survive leaving Library and locking in another tab.
    if (computerLocked && view.detailItemId?.startsWith('computer:')) closeDetail();
    if (computerLocked && isComputerItem(view.locatedStation)) view.locatedStation = null;
  }
  syncComputerAccess();
  subs.push(subscribe(COMPUTER_LOCK_EVENT, () => {
    // Saving a new lock already refreshed the grid through settings-change.
    if (computerLocked === isComputerMediaLocked(getState().settings)) return;
    syncComputerAccess();
    renderResults(); renderStatus(); updateSidebarCounts(); updateSentinelStatus();
  }));
  subs.push(subscribeComputerLibrary((next) => {
    const movesChanged = next.moved !== snapshot.moved;
    const artChanged = next.artGeneration !== snapshot.artGeneration;
    const changed = artChanged || next.items !== snapshot.items || next.folders !== snapshot.folders
      || next.missingFiles !== snapshot.missingFiles || next.loaded !== snapshot.loaded || movesChanged;
    snapshot = next;
    if (!changed) return;
    const hitsChanged = updateComputerHits(next);
    if (hitsChanged || artChanged || view.activeSource === 'favorites') {
      renderResults(); renderStatus(); updateSidebarCounts(); updateSentinelStatus();
    }
    if (view.detailItemId?.startsWith('computer:')) {
      const item = (movesChanged && movedComputerDetail(view.detailItemId, next))
        || getRestorableDetailItem(getState().currentItem, view.itemIndex, getState().favorites);
      if (isComputerItem(item)) openDetail(item);
    }
  }));

  const mountedPreference = getState().settings.showExplicitContent === true;
  const preferenceChanged = view.contentPreference != null
    && view.contentPreference !== mountedPreference;
  const previousPreference = view.contentPreference;
  view.contentPreference = mountedPreference;

  if (preferenceChanged) {
    reconcileContentPreference(previousPreference, mountedPreference);
  }
  // A preference refresh may already have restarted interrupted providers.
  // Saved collections filter locally and can leave that generation running.
  const pendingQuery = !isPersonalSource() && hasPendingCatalogQuery();
  if ((!continuing && !view.lastQuery && view.items.length === 0) || pendingQuery) {
    runSearch();
    // Background catalog renders deliberately skip the saved collections.
    if (isPersonalSource()) renderResults();
  } else {
    renderResults();
    renderStatus();
    updateSidebarCounts();
    updateSentinelStatus();
  }
  if (continuing && lockedSource) focusViewSources(effectiveStatusSources());

  const state = getState();
  const restoredDetail = movedComputerDetail(view.detailItemId, snapshot) || getRestorableDetailItem(
    state.currentItem, view.itemIndex, [...state.favorites, ...getPlaylistItems()],
  );
  if (restoredDetail) openDetail(restoredDetail);
  ui.resultsHost.parentNode.scrollTop = scrollTop;

  subs.push(subscribe('stream-failover-status', refreshFailoverBadge));
  subs.push(subscribe('current-item', (item) => {
    view.currentId = item?.id || null;
    markPlayingCard(view.currentId);
  }));
  subs.push(subscribe(REMOVED_CHANGE, syncFavoritesActions));
  subs.push(subscribe('favorites-change', () => {
    updateSidebarCounts();
    syncFavoritesActions();
    // Category counts follow the favorites (and Clear cache removes the categories).
    syncFavoriteCategories();
    if (view.activeSource === 'favorites') { renderResults(); renderStatus(); }
    else { syncCardStars(); syncDidNotPlayMarks(); syncStreamLabels(); }
    refreshDetailTrouble();
  }));
  subs.push(subscribe('station-streams-change', id => {
    const favorite = getState().favorites.find(item => item.id === id);
    if (!favorite?.needsUrl) return;
    if (view.activeSource === 'favorites') renderResults();
    refreshDetailPlaceholder(favorite);
  }));
  subs.push(subscribe('computer-stars-order', () => {
    if (view.activeSource === 'favorites') renderResults();
  }));
  subs.push(subscribe(FAVORITE_GROUPS_EVENT, () => {
    // A deleted category falls back to "All categories" before the cards are drawn.
    syncFavoriteCategories();
    if (view.activeSource === 'favorites') { renderResults(); renderStatus(); }
  }));
  // Station pictures listed, refreshed or failed: only the cards whose picture
  // changed are redrawn (render.js compares each card's artwork), and an open
  // detail panel swaps its picture if that one changed.
  subs.push(onStationImagesChange(() => { renderResults(); refreshDetailArtwork(); refreshDetailPictureControls(); }));
  // "Did not play last time" changed (a start's result, or Clear cache): only
  // the marks on the cards and the sentence in the open panel change.
  subs.push(onDidNotPlayChange(() => { syncDidNotPlayMarks(); refreshDetailTrouble(); }));
  // A station played with a new format or bitrate (or Clear cache): only
  // that text on the cards and in the open panel changes.
  subs.push(onPlayedStreamChange(() => { syncStreamLabels(); refreshDetailQuality(); }));
  subs.push(subscribe('playlists-change', () => {
    void warmPlaylistCoverKeys();
    refreshDetailPlaylistName();
    syncPersonalControls(); updateSidebarCounts();
    if (view.activeSource === 'playlists' || view.activeSource === 'favorites') { renderResults(); renderStatus(); updateSentinelStatus(); }
    else { syncDidNotPlayMarks(); syncStreamLabels(); }
    refreshDetailTrouble();
  }));
  // A failed read is tried again when My Playlists is opened (sidebar.js).
  void ensurePlaylistsLoaded();
  subs.push(subscribe('settings-change', (settings, changedKeys) => {
    // Rebuilding the grid and the open panel is slow with hundreds of cards, so
    // a change that only touches other settings (theme, video size, ...) is left
    // alone. Without a list of changed keys the Library rebuilds as before.
    if (Array.isArray(changedKeys) && changedKeys.length > 0
      && !changedKeys.some((key) => LIBRARY_SETTING_KEYS.has(key))) return;
    if (!changedKeys?.length || changedKeys.includes('computerMediaLock')) syncComputerAccess();
    const nextPreference = settings.showExplicitContent === true;
    const contentChanged = view.contentPreference !== nextPreference;
    const priorPreference = view.contentPreference;
    view.contentPreference = nextPreference;
    if (reconcileEnabledSources()) syncSidebarSources(settings.enabledSources);
    if (contentChanged) reconcileContentPreference(priorPreference, nextPreference);
    // A new favorites sort reorders the mounted cards in place (render.js).
    syncFavoritesSort();
    renderResults();
    renderStatus();
    updateSidebarCounts();
    updateSentinelStatus();
    if (view.detailItemId) {
      const nextDetail = getRestorableDetailItem(
        getState().currentItem, view.itemIndex, [...getState().favorites, ...getPlaylistItems()],
      );
      if (nextDetail) openDetail(nextDetail);
      else closeDetail();
    }
  }));
  subs.push(registerBrokenNextProvider((item) => Boolean(nextBrokenItem(item))));
  subs.push(subscribe('player-broken-next', () => {
    if (getState().mode === surfaceMode) tryNext();
  }));
  subs.push(subscribe('mode-change', (mode) => {
    if (mode !== surfaceMode) tearDown(catalogModes.has(mode));
  }));
}
