/**
 * Top-level layout for the library mode. Builds the three-column grid
 * (sidebar / main area / detail-on-demand), wires the search input,
 * the country/language/year filter chips, and the sentinel
 * IntersectionObserver. Returns the root element ready to mount.
 */

import { debounce } from '../../lib/search.js';
import { emit } from '../../lib/state.js';
import { el } from './utils.js';
import { ui } from './shell-refs.js';
import { view } from './state.js';
import {
  renderResults, renderStatus, updateSidebarCounts, updateSentinelStatus, rewindRenderWindow, syncFilterAnchor,
  onResultsScroll, onResultsWheel,
} from './render.js';
import {
  runSearch, onSentinelVisible, retrySources, loadMoreNow,
} from './chain.js';
import { buildSidebar } from './sidebar.js';
import { buildBrowseControls, buildPersonalControls } from './personal-controls.js';
import { isPersonalSource, personalFilters } from './personal.js';
import { updateComputerHits } from './computer.js';

let filterPlaceholderObserver = null;

export function disconnectShellObservers() {
  if (filterPlaceholderObserver) {
    try { filterPlaceholderObserver.disconnect(); } catch (_) {}
    filterPlaceholderObserver = null;
  }
}

function observeFilterPlaceholders() {
  filterPlaceholderObserver?.disconnect();
  if (typeof ResizeObserver !== 'function') return;
  const fields = [
    [ui.countryInput, 'Country'],
    [ui.languageInput, 'Language'],
    [ui.yearMinInput, 'From'],
    [ui.yearMaxInput, 'To'],
  ].map(([input, short]) => ({
    input, short, long: input.getAttribute('placeholder'), width: parseFloat(input.style.width),
  }));
  filterPlaceholderObserver = new ResizeObserver(() => {
    const narrow = fields.some(({ input, width }) => input.offsetWidth > 0 && input.offsetWidth < width);
    for (const { input, short, long } of fields) {
      const placeholder = narrow ? short : long;
      if (input.getAttribute('placeholder') !== placeholder) input.setAttribute('placeholder', placeholder);
    }
  });
  for (const { input } of fields) filterPlaceholderObserver.observe(input);
}

export function buildShell() {
  ui.root = el('div', { className: 'library-root' });

  ui.sidebar = el('aside', { className: 'library-sidebar' });
  if (view.lockedSource) {
    // Keep the grid's first track empty, including the narrow stacked layout.
    ui.root.style.setProperty('--library-sidebar-width', '0px');
    ui.sidebar.style.border = '0';
    ui.sidebar.setAttribute('aria-hidden', 'true');
  } else buildSidebar();

  const searchBar = el('div', { className: 'library-search-bar' });
  const wrap = el('div', { className: 'search-input-wrap' });
  wrap.appendChild(el('span', {
    className: 'search-icon',
    html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  }));
  ui.searchInput = el('input', {
    className: 'search-input',
    attrs: { type: 'search', placeholder: 'Search radio, TV, archives… try "news", "BBC", "Prelinger"', autocomplete: 'off' },
  });
  ui.searchInput.value = view.query || '';
  wrap.appendChild(ui.searchInput);
  searchBar.appendChild(wrap);

  ui.chipsHost = el('div', { className: 'filter-chips' });
  // Country / language / year filters (spec §4.1). Source-type filtering
  // lives in the sidebar; these chips refine within the chosen source/type.
  ui.countryInput = el('input', {
    className: 'chip',
    attrs: { type: 'text', placeholder: 'Country (e.g. US)', maxlength: '2', size: '6' },
    style: { width: '120px' },
    on: { input: (e) => {
      view.filters.country = e.target.value.trim().toUpperCase();
      renderResults(); renderStatus(); updateSentinelStatus();
    } },
  });
  ui.countryInput.value = view.filters.country || '';
  ui.languageInput = el('input', {
    className: 'chip',
    attrs: { type: 'text', placeholder: 'Lang (e.g. en)', size: '6' },
    style: { width: '110px' },
    on: { input: (e) => {
      view.filters.language = e.target.value.trim().toLowerCase();
      renderResults(); renderStatus(); updateSentinelStatus();
    } },
  });
  ui.languageInput.value = view.filters.language || '';
  ui.yearMinInput = el('input', {
    className: 'chip',
    attrs: { type: 'text', inputmode: 'numeric', maxlength: '4', placeholder: 'Year \u2265', size: '5', 'aria-label': 'Minimum year' },
    style: { width: '90px' },
    on: { input: (e) => {
      const digits = e.target.value.replace(/\D+/g, '').slice(0, 4);
      if (e.target.value !== digits) e.target.value = digits;
      // Typing 1990 passes through 1, 19 and 199: only a whole year, or none,
      // is a filter, so the cards are not redrawn for each partial one.
      if (digits.length !== 0 && digits.length !== 4) return;
      view.filters.yearMin = parseInt(digits, 10) || null;
      renderResults(); renderStatus(); updateSentinelStatus();
    } },
  });
  ui.yearMinInput.value = view.filters.yearMin ?? '';
  ui.yearMaxInput = el('input', {
    className: 'chip',
    attrs: { type: 'text', inputmode: 'numeric', maxlength: '4', placeholder: 'Year \u2264', size: '5', 'aria-label': 'Maximum year' },
    style: { width: '90px' },
    on: { input: (e) => {
      const digits = e.target.value.replace(/\D+/g, '').slice(0, 4);
      if (e.target.value !== digits) e.target.value = digits;
      if (digits.length !== 0 && digits.length !== 4) return;
      view.filters.yearMax = parseInt(digits, 10) || null;
      renderResults(); renderStatus(); updateSentinelStatus();
    } },
  });
  ui.yearMaxInput.value = view.filters.yearMax ?? '';
  ui.chipsHost.appendChild(ui.countryInput);
  ui.chipsHost.appendChild(ui.languageInput);
  ui.chipsHost.appendChild(ui.yearMinInput);
  ui.chipsHost.appendChild(ui.yearMaxInput);
  observeFilterPlaceholders();
  ui.filterCount = el('span', {
    className: 'library-filter-count',
    attrs: { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
  });
  searchBar.appendChild(el('div', { className: 'library-filters' }, ui.chipsHost, ui.filterCount));
  searchBar.appendChild(buildPersonalControls());
  searchBar.appendChild(buildBrowseControls());

  const main = el('section', { className: 'library-main' }, searchBar);
  const resultsArea = el('div', { className: 'results', attrs: { 'data-role': 'results' } });
  ui.searchCount = el('span', {
    className: 'results-search-count',
    attrs: { hidden: '' },
  });
  ui.statusHost = el('div', {
    className: 'results-status',
    attrs: { role: 'status', 'aria-live': 'polite', 'aria-label': 'Source loading status' },
  });
  const statusBar = el('div', { className: 'results-status-bar' }, ui.searchCount, ui.statusHost);
  // Scrolling up brings earlier items back by itself; the button is the same
  // move for keyboard users, shown while earlier items are out of the window.
  ui.windowBack = el('button', {
    className: 'btn results-window-back',
    text: 'Show earlier items',
    style: { display: 'none' },
    on: { click: () => rewindRenderWindow() },
  });
  ui.resultsHost = el('div', { className: 'cards-grid' });
  // Sentinel at the bottom of the results: when it intersects (within
  // 1000 px of) the results scroller, fire the chain. Doubles as a
  // status row + Load-more affordance.
  ui.sentinel = el('div', {
    className: 'results-loadmore',
    attrs: { 'data-role': 'sentinel' },
    text: '',
  });
  ui.sentinelStatus = el('span', { className: 'sentinel-status', text: '' });
  ui.sentinelButton = el('button', {
    className: 'btn sentinel-loadmore-btn',
    text: 'Load more',
    style: { display: 'none', marginLeft: '12px' },
    on: { click: () => {
      if (ui.sentinelButton.dataset.action === 'more') {
        loadMoreNow();
        return;
      }
      retrySources({
        restartExhausted: ui.sentinelButton.dataset.restartExhausted === 'true',
      });
    } },
  });
  ui.sentinel.appendChild(ui.sentinelStatus);
  ui.sentinel.appendChild(ui.sentinelButton);
  resultsArea.appendChild(statusBar);
  resultsArea.appendChild(ui.windowBack);
  resultsArea.appendChild(ui.resultsHost);
  resultsArea.appendChild(ui.sentinel);
  main.appendChild(resultsArea);
  main.style.display = 'grid';
  main.style.gridTemplateRows = 'auto minmax(0, 1fr)';
  main.style.overflow = 'hidden';

  ui.root.appendChild(ui.sidebar);
  ui.root.appendChild(main);

  ui.detailPanel = null;

  // Debounced search.
  const debounced = debounce(() => { if (!isPersonalSource()) runSearch(); }, 300);
  view.searchDebounced = debounced;
  ui.onClearCatalogQuery = () => {
    debounced.cancel?.();
    runSearch();
  };
  const handleSearchInput = (e) => {
    const nextValue = e.target.value;
    if (nextValue.trim() && view.activeSource !== 'playlists') emit('computer-library-needed');
    if (isPersonalSource()) {
      const filters = personalFilters();
      if (filters.query === nextValue && e.type === 'search') return;
      filters.query = nextValue;
      renderResults(); renderStatus(); updateSentinelStatus();
      return;
    }
    if (view.query === nextValue && e.type === 'search') return;
    view.query = nextValue;
    syncFilterAnchor();
    if (updateComputerHits()) {
      renderResults(); renderStatus(); updateSidebarCounts(); updateSentinelStatus();
    }
    debounced();
  };
  ui.searchInput.addEventListener('input', handleSearchInput);
  ui.searchInput.addEventListener('search', handleSearchInput);

  // Infinite-scroll observer. Fires when the sentinel is within 1000 px
  // of the visible region of the results scroller, even if the user
  // didn't generate a fresh scroll event (covers "user scrolled while
  // initial load was in flight").
  if (view.infiniteObserver) {
    try { view.infiniteObserver.disconnect(); } catch (_) {}
  }
  view.infiniteObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) onSentinelVisible();
    }
  }, { root: resultsArea, rootMargin: '1000px 0px 1000px 0px' });
  view.infiniteObserver.observe(ui.sentinel);
  // Scrolling back up slides the render window over the earlier cards before
  // the first mounted one is reached (see slideRenderWindow in render.js).
  resultsArea.addEventListener('scroll', onResultsScroll, { passive: true });
  resultsArea.addEventListener('wheel', onResultsWheel, { passive: true });

  return ui.root;
}
