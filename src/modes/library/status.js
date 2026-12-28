import { getState } from '../../lib/state.js';
import { SOURCES, getSourceLabel } from '../../lib/sources.js';
import { el } from './utils.js';
import { isComputerItem } from '../../lib/item-model.js';
import { isComputerMediaLocked } from '../../lib/computer-lock.js';
import { view } from './state.js';
import { isPersonalSource, personalFilters } from './personal.js';
import { normalizePersonalTypes } from './personal-types.js';
import { getPlaylistItems } from '../../lib/playlists.js';
import { ui } from './shell-refs.js';
import { filteredItemsForCurrentView } from './filtering.js';

const SOURCE_ID_SET = new Set(SOURCES.map((source) => source.id));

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

export function updateFilterCount(items) {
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
