/**
 * Fair cursor/snapshot orchestration for the accumulating Library pool.
 * Only explicit adapter exhaustion retires a finite cursor; every transport,
 * parse, timeout, and cancellation path keeps the same cursor recoverable.
 */

import { getState } from '../../lib/state.js';
import { SOURCES, loadAdapter } from '../../lib/sources.js';
import { catalogScheduler, CATALOG_PRIORITY } from '../../lib/catalog-scheduler.js';
import { searchOne, browsePageOne } from '../../lib/search.js';
import {
  view, addItems, enforceResidentCeiling, getCatalogPinnedIds, markCatalogMutation,
  PAGE_SIZE, AUTO_CHAIN_MIN_GAP_MS, CHAIN_RENDER_MIN_GAP_MS,
} from './state.js';
import {
  createSourceProgress, declaredWaitMs, isHeldProgress, isSlowRetryProgress, recordSourceFailure,
  recordSourceSuccess, RETRY_AFTER_MAX_MS,
  settleEachSource, sourceNoticeFromError,
} from './progress.js';
import { filterContentItems } from '../../lib/content-rating.js';
import { removeSourceItems } from './catalog-store.js';
import { createSnapshotManager } from './snapshots.js';
import { createLineWatch } from './line-watch.js';
import { updateComputerHits } from './computer.js';
import { isPersonalSource } from './personal.js';
import {
  renderResults, renderStatus, updateSidebarCounts,
  updateSentinelStatus, setSourceStatus, expandRenderWindow, effectiveStatusSources,
} from './render.js';

let unbindVisibility = null;
let unbindSnapshotVisibility = null;

/** A live list (media.ccc.de, Owncast) is refreshed only while it is on
 *  screen: the Library open, the window not hidden, and the view listing
 *  that source (All, its own entry, or a type it has). */
function snapshotVisible(sourceId) {
  return view.catalogActive === true && globalThis.document?.visibilityState !== 'hidden'
    && effectiveStatusSources().includes(sourceId);
}

/** Call when what the Library shows changes: hidden live lists stop
 *  refreshing; shown ones refresh when due. A live list that has not been
 *  looked up yet (the window was hidden at the time) is looked up now. */
export function syncSnapshotVisibility() {
  if (!view.catalogActive) return;
  snapshotManager.syncVisibility();
  for (const source of SOURCES) {
    if (view.sourceProgress.has(source.id)) discoverSnapshot(source.id);
  }
}

export function fetchSourcesAllEnabled() {
  return SOURCES
    .filter((source) => getState().settings.enabledSources[source.id] !== false)
    .map((source) => source.id);
}

function sourceEnabled(sourceId) {
  return getState().settings.enabledSources[sourceId] !== false;
}

function mergeFiniteStatus(sourceId, finite) {
  const previous = view.sourceStatus.get(sourceId) || {};
  const snapshot = previous.snapshot ?? view.snapshotState.get(sourceId) ?? null;
  setSourceStatus(sourceId, { ...previous, ...finite, snapshot });
}

/** Browse keeps collecting in the background while a search is shown, but
 *  the visible status of a source then belongs to its search: a browse page
 *  must not turn a finished search back into "loading" or "more". The browse
 *  state stays in its progress and comes back when the search is cleared. */
function mergeBrowseStatus(sourceId, finite) {
  if ((view.lastQuery || '').trim()) return;
  mergeFiniteStatus(sourceId, finite);
}

const snapshotManager = createSnapshotManager({
  scheduler: catalogScheduler,
  loadAdapter,
  store: view,
  getPinnedIds: () => getCatalogPinnedIds(),
  isSourceEnabled: sourceEnabled,
  isVisible: (sourceId) => snapshotVisible(sourceId),
  getRefreshOptions: () => ({
    showExplicitContent: getState().settings.showExplicitContent === true,
  }),
  filterItems: (items) => filterContentItems(items, getState().settings),
  onState: (sourceId, snapshot) => {
    const previous = view.sourceStatus.get(sourceId) || {};
    if (!snapshot) {
      const next = { ...previous };
      delete next.snapshot;
      setSourceStatus(sourceId, next);
    } else {
      setSourceStatus(sourceId, { ...previous, snapshot });
    }
    if (view.catalogActive) queueChainRender();
  },
  onItemsChanged: () => {
    markCatalogMutation();
    enforceResidentCeiling();
    if (view.catalogActive) queueChainRender();
  },
});

function clearChainTimer() {
  if (view.chainTimer != null) clearTimeout(view.chainTimer);
  view.chainTimer = null;
}

function ensureProgress(sourceId) {
  let progress = view.sourceProgress.get(sourceId);
  if (!progress) {
    progress = createSourceProgress();
    view.sourceProgress.set(sourceId, progress);
  }
  return progress;
}

function resetBrowseProgress(sourceIds = fetchSourcesAllEnabled()) {
  clearChainTimer();
  view.sourceProgress.clear();
  view.sourceCounts.clear();
  view.exhausted = new Set();
  view.enabledSourcesSnapshot = new Set(sourceIds);
  for (const id of sourceIds) view.sourceProgress.set(id, createSourceProgress());
}

function renderChainState() {
  if (!view.catalogActive) return;
  // Favorites and My Playlists list saved items, not the catalog pool, so a
  // background catalog arrival has nothing new to draw in their grid.
  if (!isPersonalSource()) renderResults();
  renderStatus();
  updateSidebarCounts();
  updateSentinelStatus();
}

let renderQueued = false;
let renderTimer = null;
let lastChainRenderAt = 0;
function queueChainRender() {
  if (renderQueued || !view.catalogActive) return;
  renderQueued = true;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const delay = Math.max(0, CHAIN_RENDER_MIN_GAP_MS - (now - lastChainRenderAt));
  const flush = () => {
    renderTimer = null;
    renderQueued = false;
    lastChainRenderAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    renderChainState();
  };
  const scheduleFrame = () => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
    else queueMicrotask(flush);
  };
  if (delay > 0) renderTimer = setTimeout(scheduleFrame, delay);
  else scheduleFrame();
}

function statusFromProgress(progress) {
  if (progress.inFlight) return { state: 'loading', count: progress.loaded };
  if (progress.stopped && progress.error) {
    return {
      state: 'error', count: progress.loaded, error: progress.error, notice: progress.notice, retryAt: 0,
      slow: false,
    };
  }
  if (progress.error) {
    return {
      state: progress.rateLimited ? 'rate-limited' : 'retrying',
      count: progress.loaded,
      error: progress.error,
      notice: progress.notice,
      retryAt: progress.retryAt,
      // Quick retries used up: asked again only every few minutes.
      slow: isSlowRetryProgress(progress),
    };
  }
  if (progress.exhausted) return { state: 'complete', count: progress.loaded };
  return { state: 'more', count: progress.loaded };
}

function restoreBrowseStatuses() {
  view.sourceStatus.clear();
  for (const id of SOURCES.map((source) => source.id)) {
    if (!sourceEnabled(id)) {
      mergeFiniteStatus(id, { state: 'disabled', count: 0 });
      continue;
    }
    mergeFiniteStatus(id, statusFromProgress(ensureProgress(id)));
  }
}

function currentGenerationSignal() {
  if (!view.loadAbort || view.loadAbort.signal.aborted) view.loadAbort = new AbortController();
  return view.loadAbort.signal;
}

function beginGeneration() {
  searchJobs.clear();
  view.loadAbort?.abort(new DOMException('Catalog generation replaced', 'AbortError'));
  view.loadAbort = new AbortController();
  view.searchGen += 1;
  return { generation: view.searchGen, signal: view.loadAbort.signal };
}

function scheduleNextLoad(minimumDelay = AUTO_CHAIN_MIN_GAP_MS) {
  clearChainTimer();
  if (!view.catalogActive) {
    updateSentinelStatus();
    return;
  }
  const now = Date.now();
  const waiting = fetchSourcesAllEnabled()
    .map((id) => ensureProgress(id))
    .filter((progress) => !progress.exhausted && !progress.inFlight && !progress.stopped);
  if (waiting.length === 0) {
    updateSentinelStatus();
    return;
  }
  const ready = waiting.some((progress) => progress.retryAt <= now);
  const earliestRetry = Math.min(...waiting.map((progress) => progress.retryAt || now));
  const delay = ready ? Math.max(0, minimumDelay) : Math.max(minimumDelay, earliestRetry - now);
  view.chainTimer = setTimeout(() => {
    view.chainTimer = null;
    maybeLoadMore();
  }, delay);
}

function cursorKey(cursor) {
  try { return JSON.stringify(cursor ?? null); } catch (_) { return String(cursor); }
}

function discoverSnapshot(sourceId) {
  // The first lookup of a live list does not wait for a view that lists it.
  // Every other source is collected from the start whatever view is open;
  // a live list that waited would sit at 0 beside them (the Library opens on
  // Favorites when there are any) and look stuck. Only its repeated refresh
  // is kept to the time it is on screen (snapshotVisible).
  if (!view.catalogActive || !sourceEnabled(sourceId)
      || globalThis.document?.visibilityState === 'hidden') return;
  if (snapshotManager.hasDiscovered(sourceId)) return;
  // Snapshot lifetime belongs to the mode/source manager, not to a finite
  // browse or text-search generation. Mode pause and source disable already
  // abort it explicitly; replacing a search must not strand live discovery.
  snapshotManager.refresh(sourceId).catch((error) => {
    if (error?.name !== 'AbortError') console.warn(`[${sourceId}] snapshot refresh failed:`, error);
  });
}

async function fetchBrowsePage(sourceId, generation, options = {}) {
  const progress = ensureProgress(sourceId);
  if (progress.exhausted || progress.stopped || progress.inFlight || progress.retryAt > Date.now()
      || !sourceEnabled(sourceId)) return;
  progress.inFlight = true;
  view.loadingMore = true;
  mergeBrowseStatus(sourceId, { state: 'loading', count: progress.loaded });
  const generationSignal = options.signal || currentGenerationSignal();
  const requestedCursorKey = cursorKey(progress.cursor);
  // The first page after the user's Retry asks afresh (`force`): a podcast
  // feed in its wait after a failure is asked again (gpodder.js).
  const force = progress.forceNext === true;
  progress.forceNext = false;

  try {
    const page = await catalogScheduler.enqueue({
      sourceId,
      key: `browse:${generation}:${requestedCursorKey}`,
      priority: options.priority ?? CATALOG_PRIORITY.PREFETCH,
      signal: generationSignal,
      task: ({ signal }) => browsePageOne(sourceId, {
        limit: PAGE_SIZE,
        cursor: progress.cursor,
        signal,
        ...(force ? { force: true } : {}),
      }),
    });
    if (generation !== view.searchGen || generationSignal.aborted || !sourceEnabled(sourceId)) return;
    if (page.exhausted !== true
        && (page.cursor == null || cursorKey(page.cursor) === requestedCursorKey)) {
      throw new TypeError(`[${sourceId}] non-exhausted browse page did not advance its cursor`);
    }

    addItems(page.items, '', { kind: 'finite' });
    const sessionCount = view.sessionCounts.get(sourceId) || 0;
    recordSourceSuccess(progress, page, sessionCount);
    progress.wokenAt = 0; // it answered: the next drop may wake it at once
    view.sourceCounts.set(sourceId, sessionCount);
    if (progress.exhausted) view.exhausted.add(sourceId);
    else view.exhausted.delete(sourceId);
    mergeBrowseStatus(sourceId, statusFromProgress(progress));
    queueMicrotask(() => discoverSnapshot(sourceId));
  } catch (error) {
    if (generation !== view.searchGen || generationSignal.aborted || error?.name === 'AbortError') return;
    if (!sourceEnabled(sourceId)) {
      mergeFiniteStatus(sourceId, { state: 'disabled', count: progress.loaded });
      return;
    }
    recordSourceFailure(progress, error);
    view.exhausted.delete(sourceId);
    mergeBrowseStatus(sourceId, statusFromProgress(progress));
    // The live list is another request: a failed archive page does not hold it back.
    queueMicrotask(() => discoverSnapshot(sourceId));
  } finally {
    progress.inFlight = false;
    view.loadingMore = [...view.sourceProgress.values()].some((item) => item.inFlight);
    if (generation === view.searchGen && !generationSignal.aborted) {
      if (sourceEnabled(sourceId)) mergeBrowseStatus(sourceId, statusFromProgress(progress));
      queueChainRender();
      if (options.autoChain !== false) scheduleNextLoad();
    } else if (view.catalogActive && view.sourceProgress.get(sourceId) === progress
        && searchWaitGeneration !== view.searchGen) {
      // The page belonged to a replaced generation (for example a search that
      // was cleared). The new generation may already have restored this
      // source as "loading" and skipped it while the old request unwound;
      // settle its status now and let the chain schedule it again.
      if (sourceEnabled(sourceId)) mergeBrowseStatus(sourceId, statusFromProgress(progress));
      queueChainRender();
      scheduleNextLoad();
    }
  }
}

// The generation whose searches are still being waited for; browse must not
// start before that wait ends (runSearch schedules it afterwards).
let searchWaitGeneration = 0;
// The browse wait can end before a queued search runs, and a provider
// enabled later never joins that wait. Track the current job per provider
// until it settles, including the microtask before the scheduler sees it.
const searchJobs = new Map();
const interruptedSources = new Set();

// lastQuery identifies the results already in the pool, including partial
// results. A paused search still needs to finish even when its text matches.
export function hasPendingCatalogQuery() {
  return interruptedSources.size > 0 || (view.query || '').trim() !== (view.lastQuery || '').trim();
}

export async function runSearch() {
  const query = (view.query || '').trim();
  // Pause already advanced the generation. Keep any newly enabled sources
  // that joined it on mount and the results of providers that finished.
  const resume = query && query === view.lastQuery && interruptedSources.size > 0;
  const { generation, signal } = resume
    ? { generation: view.searchGen, signal: currentGenerationSignal() }
    : beginGeneration();
  if (!resume) interruptedSources.clear();
  clearChainTimer();
  view.catalogActive = true;
  view.lastQuery = query;
  updateComputerHits();

  const hasBrowseHistory = view.sourceCounts.size > 0
    || [...view.sourceProgress.values()].some((progress) => (
      progress.cursor != null || progress.failures > 0 || progress.exhausted
    ));
  if (!query && hasBrowseHistory) {
    view.loading = false;
    restoreBrowseStatuses();
    renderChainState();
    scheduleNextLoad(0);
    return;
  }

  if (!query) {
    const sourceIds = fetchSourcesAllEnabled();
    resetBrowseProgress(sourceIds);
    view.sourceStatus.clear();
    view.loading = true;
    for (const source of SOURCES) {
      const enabled = sourceIds.includes(source.id);
      setSourceStatus(source.id, { state: enabled ? 'loading' : 'disabled', count: 0 });
      catalogScheduler.setSourceEnabled(source.id, enabled);
    }
    renderChainState();
    await Promise.allSettled(sourceIds.map((sourceId) => fetchBrowsePage(sourceId, generation, {
      priority: CATALOG_PRIORITY.INITIAL,
      signal,
    })));
    if (generation !== view.searchGen || signal.aborted) return;
    view.loading = false;
    renderChainState();
    scheduleNextLoad();
    return;
  }

  // Search is a bounded page-0 snapshot. Partial results still render as each
  // scheduled source completes; the finite browse cursors remain independent.
  view.loading = false;
  if (!resume) view.sourceStatus.clear();
  const startedAt = Date.now();
  // New queries skip held sources. Interrupted jobs return to their place
  // behind the scheduler's cooldown, without blocking the other providers.
  const enabledIds = fetchSourcesAllEnabled();
  const sourceIds = enabledIds.filter(id => resume
    ? interruptedSources.has(id) && !searchJobs.has(id)
    : !sourceInDeclaredHold(id, startedAt));
  for (const source of SOURCES) {
    if (resume && !interruptedSources.has(source.id)) continue;
    const status = enabledIds.includes(source.id)
      ? searchStartStatus(source.id, startedAt)
      : { state: 'disabled', count: 0 };
    mergeFiniteStatus(source.id, status);
  }
  interruptedSources.clear();
  renderChainState();

  const searches = searchCatalogSources(sourceIds, query, { generation, signal });
  // Browse resumes once every search has settled, as it always did, except
  // that a search whose source is in a declared hold (now, not just when the
  // search began) may stay queued behind it and is not waited for.
  const searchCurrent = () => generation === view.searchGen && !signal.aborted;
  // A replaced or cancelled search ends the wait at once (no timer left).
  searchWaitGeneration = generation;
  await searches.untilSettledExcept((id) => !searchCurrent() || sourceInDeclaredHold(id), { signal });
  if (searchWaitGeneration === generation) searchWaitGeneration = 0;
  if (!searchCurrent()) return;
  renderChainState();
  scheduleNextLoad();
}

function searchStartStatus(sourceId, now = Date.now()) {
  const progress = ensureProgress(sourceId);
  if (isHeldProgress(progress, now)) return { ...statusFromProgress(progress), count: 0 };
  const wait = catalogScheduler.declaredCooldownRemainingMs(sourceId);
  return wait > 0
    ? { state: 'rate-limited', count: 0, error: 'Waiting for the provider', notice: '', retryAt: now + wait }
    : { state: 'loading', count: 0, error: '', notice: '', retryAt: 0 };
}

function searchCatalogSources(sourceIds, query, {
  generation, signal, key = `search:${generation}:${query}`, priority = CATALOG_PRIORITY.SEARCH,
}) {
  for (const id of sourceIds) {
    // Some provider holds are recorded only on the browse cursor. Keep
    // those deadlines too when queuing a replacement or re-enabled source.
    const progress = view.sourceProgress.get(id);
    if (isHeldProgress(progress)) {
      catalogScheduler.setCooldown(id, progress.retryAt, { absolute: true, declared: true });
    }
    searchJobs.set(id, key);
    interruptedSources.delete(id);
  }
  return settleEachSource(sourceIds, (sourceId) => catalogScheduler.enqueue({
    sourceId,
    key,
    priority,
    signal,
    task: ({ signal: taskSignal }) => {
      const stale = () => taskSignal.aborted || generation !== view.searchGen;
      // A source may return partial results while one of its lanes went on
      // hold (for example cached audio while its video lane is blocked). Keep
      // the results and still show why the source is waiting.
      let heldLaneError = null;
      return searchOne(sourceId, query, {
        limit: PAGE_SIZE,
        offset: 0,
        signal: taskSignal,
        throwOnError: true,
        onLaneError: (_lane, error) => {
          if (Number(error?.retryAfterMs) > 0) heldLaneError = error;
        },
        onPartial: (id, items) => {
          if (stale()) return;
          addItems(items, query, { kind: 'search' });
          if (heldLaneError) recordSearchFailure(id, heldLaneError, items.length);
          else mergeFiniteStatus(id, { state: 'ready', count: items.length });
          queueChainRender();
        },
        onError: (id, error) => {
          if (stale()) return;
          recordSearchFailure(id, error, 0);
        },
      });
    },
  }), (sourceId) => {
    // A disable/re-enable can replace the job within the same generation.
    if (generation !== view.searchGen || signal.aborted || searchJobs.get(sourceId) !== key) return;
    searchJobs.delete(sourceId);
    // A search-first session must still enroll live-snapshot adapters in their
    // independent refresh lifecycle. The adapter can donate the just-loaded
    // verified result, avoiding another network request while the manager takes
    // ownership of its timer and stale state. This touches only the source
    // that just settled, so a source on a long hold delays nobody else.
    discoverSnapshot(sourceId);
    queueChainRender();
  });
}

/** A new, empty browse progress that still carries a declared hold of
 *  `before`, so starting a list again never shortens the wait. */
function freshProgressKeepingHold(before, now = Date.now()) {
  const fresh = createSourceProgress();
  if (isHeldProgress(before, now)) {
    Object.assign(fresh, {
      retryAt: before.retryAt, error: before.error, notice: before.notice,
      rateLimited: true, failures: before.failures,
    });
  }
  return fresh;
}

/** A source waiting out a declared delay: its own recorded hold, or a
 *  scheduler cooldown the provider declared (Retry-After), for as long as it
 *  lasts. Ordinary failure backoff is not a declared delay. This is the one
 *  test used before Retry now, a search, or a preference change contacts a
 *  source. */
function sourceInDeclaredHold(sourceId, now = Date.now()) {
  if (isHeldProgress(view.sourceProgress.get(sourceId), now)) return true;
  return catalogScheduler.declaredCooldownRemainingMs(sourceId) > 0;
}

/** A source woken because the line came back is not woken again this soon
 *  unless it answered in between: if the sign was wrong and the provider
 *  itself is down, it is still asked far less often than it would allow. */
const WAKE_AGAIN_MS = 5 * 60_000;

/** Sources waiting in their slow retry while the catalog is being browsed.
 *  A source inside a wait its provider declared is not one of them. */
function slowWaitingSourceIds(now = Date.now()) {
  if (!view.catalogActive || (view.lastQuery || '').trim()) return [];
  return fetchSourcesAllEnabled().filter((sourceId) => {
    const progress = view.sourceProgress.get(sourceId);
    return Boolean(progress) && isSlowRetryProgress(progress) && !progress.inFlight
      && progress.retryAt > now && !sourceInDeclaredHold(sourceId, now)
      && !(progress.wokenAt > 0 && now - progress.wokenAt < WAKE_AGAIN_MS);
  });
}

/** The line dropped and is back (line-watch.js): the waiting sources are
 *  asked again now. Their failure count stays, so one that fails again goes
 *  straight back to its long wait. */
function wakeWaitingSources() {
  const sourceIds = slowWaitingSourceIds();
  if (sourceIds.length === 0) return;
  for (const sourceId of sourceIds) {
    catalogScheduler.resetSource(sourceId);
    const progress = ensureProgress(sourceId);
    progress.retryAt = 0;
    progress.wokenAt = Date.now();
    // Ask afresh, as Retry now does: a podcast feed that failed while the line
    // was down is not left to wait out its own pause (fetchBrowsePage).
    progress.forceNext = true;
    mergeFiniteStatus(sourceId, statusFromProgress(progress));
  }
  renderChainState();
  scheduleNextLoad(0);
}

const lineWatch = createLineWatch({
  waitingCount: () => slowWaitingSourceIds().length,
  wake: wakeWaitingSources,
});

/** Tests: what the Library does when the line comes back. */
export { slowWaitingSourceIds, wakeWaitingSources };

/**
 * What the user is looking at goes first. For the sources of the selected
 * view, queued work jumps ahead of background prefetch, and a browse first
 * page that is not queued or running yet starts now at user priority.
 */
export function focusViewSources(sourceIds) {
  if (!view.catalogActive) return;
  const searching = Boolean((view.lastQuery || '').trim());
  const generation = view.searchGen;
  const now = Date.now();
  for (const sourceId of sourceIds) {
    if (!sourceEnabled(sourceId)) continue;
    if (catalogScheduler.promote(sourceId, CATALOG_PRIORITY.USER) > 0 || searching) continue;
    const progress = ensureProgress(sourceId);
    const firstPagePending = !progress.exhausted && progress.cursor == null && progress.loaded === 0;
    if (!firstPagePending || progress.inFlight || progress.retryAt > now) continue;
    fetchBrowsePage(sourceId, generation, {
      priority: CATALOG_PRIORITY.USER,
      signal: currentGenerationSignal(),
    });
  }
}

/** Show a search failure for one source; a declared wait also holds its browse cursor. */
function recordSearchFailure(id, error, count) {
  // A cooldown the source declared covers the whole source, so the
  // browse cursor must not knock again before it ends either.
  const declared = declaredWaitMs(error);
  const progress = ensureProgress(id);
  if (Number.isFinite(declared) && declared > 0 && !progress.inFlight) {
    recordSourceFailure(progress, error);
  }
  mergeFiniteStatus(id, {
    state: Number(error?.status) === 429 || Number.isFinite(declared) ? 'rate-limited' : 'retrying',
    count,
    error: String(error?.message || error),
    notice: sourceNoticeFromError(error),
    retryAt: Date.now() + Math.min(RETRY_AFTER_MAX_MS, Number(error?.retryAfterMs || 0)),
  });
}

export async function loadMore(options = {}) {
  if (!view.catalogActive) return;
  const priority = options.priority ?? CATALOG_PRIORITY.PREFETCH;
  const generation = view.searchGen;
  const signal = currentGenerationSignal();
  const now = Date.now();
  const readyIds = fetchSourcesAllEnabled().filter((sourceId) => {
    const progress = ensureProgress(sourceId);
    return !progress.exhausted && !progress.inFlight && progress.retryAt <= now;
  });
  if (readyIds.length === 0) {
    scheduleNextLoad();
    return;
  }
  view.loadingMore = true;
  updateSentinelStatus();
  await Promise.allSettled(readyIds.map((sourceId) => fetchBrowsePage(sourceId, generation, {
    priority,
    signal,
  })));
  if (generation !== view.searchGen || signal.aborted) return;
  renderChainState();
  scheduleNextLoad();
}

export function maybeLoadMore(options = {}) {
  if (!view.catalogActive) return;
  loadMore(options).catch((error) => {
    if (error?.name !== 'AbortError') console.error('[library] loadMore failed:', error);
    view.loadingMore = false;
    scheduleNextLoad();
  });
}

export function retrySources({ restartExhausted = true } = {}) {
  clearChainTimer();
  // A source inside a wait it declared (Retry-After, or an explained hold)
  // keeps waiting; Retry now only retries the others.
  const now = Date.now();
  const retryIds = fetchSourcesAllEnabled().filter((sourceId) => !sourceInDeclaredHold(sourceId, now));
  for (const sourceId of retryIds) {
    snapshotManager.refresh(sourceId, {
      priority: CATALOG_PRIORITY.USER,
      force: true,
    }).catch((error) => {
      if (error?.name !== 'AbortError') {
        console.warn(`[${sourceId}] manual snapshot retry failed:`, error);
      }
    });
  }
  if ((view.lastQuery || '').trim()) {
    for (const sourceId of retryIds) catalogScheduler.resetSource(sourceId);
    return runSearch().catch((error) => {
      if (error?.name !== 'AbortError') console.error('[library] search retry failed:', error);
    });
  }
  for (const sourceId of retryIds) {
    catalogScheduler.resetSource(sourceId);
    let progress = ensureProgress(sourceId);
    if (restartExhausted && progress.exhausted) {
      progress = createSourceProgress();
      view.sourceProgress.set(sourceId, progress);
      view.sourceCounts.delete(sourceId);
    } else {
      progress.failures = 0;
      progress.retryAt = 0;
      progress.error = '';
      progress.notice = '';
      progress.rateLimited = false;
      progress.stopped = false;
    }
    if (restartExhausted) {
      progress.exhausted = false;
      view.exhausted.delete(sourceId);
    }
    progress.forceNext = true; // fetchBrowsePage
    mergeFiniteStatus(sourceId, statusFromProgress(progress));
  }
  renderChainState();
  queueMicrotask(() => maybeLoadMore({ priority: CATALOG_PRIORITY.USER }));
}

export function loadMoreNow() {
  maybeLoadMore({ priority: CATALOG_PRIORITY.USER });
}

let enabledSearchSequence = 0;

export function reconcileEnabledSources() {
  const current = new Set(fetchSourcesAllEnabled());
  const previous = view.enabledSourcesSnapshot;
  const newlyEnabled = [...current].filter((sourceId) => !previous.has(sourceId));
  const changed = current.size !== previous.size || newlyEnabled.length > 0;
  for (const source of SOURCES) {
    const sourceId = source.id;
    const enabled = current.has(sourceId);
    catalogScheduler.setSourceEnabled(sourceId, enabled);
    if (enabled && !previous.has(sourceId)) {
      // Switching a source off and on starts its list again, but never
      // forgets a wait the source declared or the reason it gave.
      const fresh = freshProgressKeepingHold(view.sourceProgress.get(sourceId));
      view.sourceProgress.set(sourceId, fresh);
      view.sourceCounts.delete(sourceId);
      view.exhausted.delete(sourceId);
      if (isHeldProgress(fresh)) mergeFiniteStatus(sourceId, statusFromProgress(fresh));
      snapshotManager.enableSource(sourceId);
    } else if (!enabled && previous.has(sourceId)) {
      searchJobs.delete(sourceId);
      interruptedSources.delete(sourceId);
      snapshotManager.disableSource(sourceId);
      const removed = removeSourceItems(view, sourceId);
      if (removed.length > 0) markCatalogMutation();
      const progress = view.sourceProgress.get(sourceId);
      if (progress) progress.inFlight = false;
      mergeFiniteStatus(sourceId, { state: 'disabled', count: 0 });
    } else if (!enabled) {
      // A source that was already disabled has no work to cancel. Keep its
      // visible status and transient pool defensive without repeatedly
      // advancing snapshot generations on unrelated settings changes.
      const removed = removeSourceItems(view, sourceId);
      if (removed.length > 0) markCatalogMutation();
      mergeFiniteStatus(sourceId, { state: 'disabled', count: 0 });
    }
  }
  view.enabledSourcesSnapshot = current;
  if (changed) {
    clearChainTimer();
    if (view.catalogActive) {
      const query = (view.lastQuery || '').trim();
      if (query && newlyEnabled.length) {
        for (const sourceId of newlyEnabled) mergeFiniteStatus(sourceId, searchStartStatus(sourceId));
        searchCatalogSources(newlyEnabled, query, {
          generation: view.searchGen, signal: currentGenerationSignal(),
          key: `search:enabled:${++enabledSearchSequence}`,
        });
      }
      queueMicrotask(() => maybeLoadMore());
    }
    // A switch changes which live lists the current view can show.
    syncSnapshotVisibility();
  }
  return changed;
}

const CONTENT_AWARE_FINITE_SOURCES = Object.freeze(['iptv-org', 'gpodder', 'peertube']);
const CONTENT_AWARE_SNAPSHOT_SOURCES = Object.freeze(['owncast']);

/**
 * Replace the active Library generation when the deliberate content setting
 * changes. Turning off is an immediate local filter. Turning on replays only
 * the three rating-aware finite adapters (their IPTV/podcast caches are local;
 * PeerTube intentionally performs a fresh upstream page) plus Owncast's cached
 * verified snapshot.
 */
export function reconcileContentPreference(previous, current) {
  const showExplicit = current === true;
  view.contentPreference = showExplicit;
  view.renderSignature = '';
  const { generation, signal } = beginGeneration();
  clearChainTimer();

  // Rating-aware cursors are defined over different visible pools. Reset
  // them on both transitions so the next user-driven page cannot skip safe
  // rows (or repeat an upstream PeerTube cursor from the opposite policy).
  // A source inside a declared wait still starts its list again, but keeps
  // the wait: no scheduler reset and no request until it ends.
  const now = Date.now();
  const contentSourceIds = CONTENT_AWARE_FINITE_SOURCES.filter(sourceEnabled);
  const finiteSourceIds = contentSourceIds.filter((sourceId) => !sourceInDeclaredHold(sourceId, now));
  for (const sourceId of contentSourceIds) {
    const held = !finiteSourceIds.includes(sourceId);
    if (!held) catalogScheduler.resetSource(sourceId);
    const fresh = freshProgressKeepingHold(view.sourceProgress.get(sourceId), now);
    view.sourceProgress.set(sourceId, fresh);
    view.sourceCounts.delete(sourceId);
    view.exhausted.delete(sourceId);
    mergeFiniteStatus(sourceId, held ? statusFromProgress(fresh) : {
      state: showExplicit && view.catalogActive ? 'loading' : 'more',
      count: 0,
      error: '',
    });
  }

  for (const sourceId of CONTENT_AWARE_SNAPSHOT_SOURCES) {
    snapshotManager.invalidateSource(sourceId);
    if (sourceEnabled(sourceId) && view.catalogActive) {
      snapshotManager.refresh(sourceId, {
        priority: CATALOG_PRIORITY.USER,
        showExplicitContent: showExplicit,
      }).catch((error) => {
        if (error?.name !== 'AbortError') {
          console.warn(`[${sourceId}] content snapshot refresh failed:`, error);
        }
      });
    }
  }

  queueChainRender();
  if (!showExplicit || !view.catalogActive) {
    // The chain timer was cleared above; re-arm it so every source, a held
    // one included, is picked up again (a held one when its wait ends).
    if (view.catalogActive) scheduleNextLoad();
    return Promise.resolve([]);
  }

  const query = (view.lastQuery || '').trim();
  const settled = query
    ? searchCatalogSources(finiteSourceIds, query, {
      generation, signal,
      key: `content-search:${generation}:${query}`,
      priority: CATALOG_PRIORITY.USER,
    }).all
    : Promise.allSettled(finiteSourceIds.map((sourceId) => fetchBrowsePage(sourceId, generation, {
      priority: CATALOG_PRIORITY.USER,
      signal,
      autoChain: false,
    })));

  return settled.finally(() => {
    if (generation !== view.searchGen || signal.aborted) return;
    queueChainRender();
    // Same wake-up as the normal chain, including for a skipped held source.
    scheduleNextLoad();
  });
}

export function resumeCatalogWork() {
  view.catalogActive = true;
  currentGenerationSignal();
  if (!unbindVisibility) unbindVisibility = catalogScheduler.bindVisibility();
  snapshotManager.resume();
  if (!unbindSnapshotVisibility && globalThis.document?.addEventListener) {
    const onVisibility = () => syncSnapshotVisibility();
    globalThis.document.addEventListener('visibilitychange', onVisibility);
    unbindSnapshotVisibility = () => globalThis.document.removeEventListener('visibilitychange', onVisibility);
  }
  if (!view.lastQuery) restoreBrowseStatuses();
  lineWatch.start();
  scheduleNextLoad(0);
}

export function pauseCatalogWork() {
  if (!view.catalogActive && !unbindVisibility) return;
  for (const id of searchJobs.keys()) interruptedSources.add(id);
  searchJobs.clear();
  view.catalogActive = false;
  view.searchGen += 1;
  lineWatch.stop();
  clearChainTimer();
  if (renderTimer != null) clearTimeout(renderTimer);
  renderTimer = null;
  renderQueued = false;
  view.searchDebounced?.cancel?.();
  view.searchDebounced = null;
  view.loadAbort?.abort(new DOMException('Library mode paused', 'AbortError'));
  view.loadAbort = null;
  view.loading = false;
  view.loadingMore = false;
  for (const progress of view.sourceProgress.values()) progress.inFlight = false;
  snapshotManager.pause();
  if (unbindVisibility) unbindVisibility();
  unbindVisibility = null;
  if (unbindSnapshotVisibility) unbindSnapshotVisibility();
  unbindSnapshotVisibility = null;
}

export function onSentinelVisible() {
  if (!view.catalogActive) return;
  if (view.activeSource === 'playlists') {
    expandRenderWindow();
    return;
  }
  const poolSize = view.activeSource === 'favorites'
    ? (getState().favorites || []).length
    : view.items.length;
  if (poolSize === 0) return;
  const advanced = expandRenderWindow();
  if (advanced) {
    scheduleNextLoad(0);
    return;
  }
  maybeLoadMore();
}
