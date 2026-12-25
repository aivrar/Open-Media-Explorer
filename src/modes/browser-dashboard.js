/**
 * Master Web Favorites Dashboard for the Browser tab's Home view.
 *
 * Scales cleanly from a handful of starter shortcuts to hundreds of saved web
 * pages (streams, channels, playlists, or ordinary websites), all synced live
 * with Library > Favorites and Tuner > Favorites.
 */

import { getState, removeFavorite } from '../lib/state.js';
import {
  addFavoriteToGroup,
  createFavoriteGroup,
  deleteFavoriteGroup,
  favoriteGroupCounts,
  favoriteGroupsSnapshot,
  MAX_FAVORITE_GROUPS,
  MAX_GROUP_NAME_LENGTH,
  removeFavoriteFromGroup,
  renameFavoriteGroup,
  UNCATEGORIZED,
} from '../lib/favorite-groups.js';
import { favoritesInDisplayOrder } from '../lib/favorites-order.js';
import { favoriteNamesSnapshot, withFavoriteName } from '../lib/favorite-names.js';
import { renameFavorite } from '../lib/favorite-rename.js';
import {
  isWebBookmarkItem,
  moveBookmarkByStep,
  reorderBookmarkList,
  safeBrowserArtworkUrl,
  webItemUrl,
  webUrlComparisonKey,
} from '../lib/browser-client.js';
import {
  artworkSourceFor, isArtworkRelayUrl, isStationImageSource, loadArtworkImage, resolveArtworkRelay,
} from '../lib/artwork.js';
import { artworkInitials, initialsHue } from '../lib/initials.js';
import { closeCategoryMenu, toggleCategoryMenu } from './library/card-category.js';

const DASHBOARD_VIEW_KEY = 'worldmedia.browser.dashboard.view';
const DASHBOARD_SORT_KEY = 'worldmedia.browser.dashboard.sort';
const STARTER_IDS = [
  'web-youtube', 'web-soundcloud', 'web-bandcamp', 'web-mixcloud',
  'web-twitch', 'web-somafm', 'web-radioparadise', 'web-pluto', 'web-tubi',
];

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function shortHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_) {
    return String(url || '');
  }
}

function normalizeUrlKey(raw) {
  return webUrlComparisonKey(raw);
}

function readPref(key, fallback, allowed) {
  try {
    const val = globalThis.localStorage?.getItem?.(key);
    return allowed.includes(val) ? val : fallback;
  } catch (_) {
    return fallback;
  }
}

function savePref(key, value) {
  try { globalThis.localStorage?.setItem?.(key, value); } catch (_) {}
}

export function createBrowserDashboard(container, {
  onNavigate,
  onReturnToPage,
  onOpenAddUrl,
  onPinUrl,
  onUnpinBookmark,
  onReorderBookmarks,
  onRestoreDefaults,
  onOpenLibraryFavorites,
  getBookmarks,
  getBrowserState,
}) {
  let activeCategory = ''; // '' | groupId | UNCATEGORIZED
  let query = '';
  let sortMode = readPref(DASHBOARD_SORT_KEY, 'order', ['order', 'az', 'site']);
  let viewMode = readPref(DASHBOARD_VIEW_KEY, 'cards', ['cards', 'compact']);
  let selectMode = false;
  const selectedIds = new Set();
  let artAbort = null;
  let listFormMode = ''; // '' | 'create' | 'rename'
  let feedbackText = '';
  let destroyed = false;

  container.innerHTML = `
    <div class="browser-dash" data-role="dash">
      <div class="browser-dash-return" data-role="dash-return" hidden>
        <div class="browser-dash-return-info">
          <span class="browser-dash-return-dot" aria-hidden="true"></span>
          <span class="browser-dash-return-text" data-role="dash-return-text"></span>
        </div>
        <button class="btn btn-primary" type="button" data-dash-act="return-page">Return to open page</button>
      </div>

      <section class="browser-dash-section browser-dash-pinned" aria-labelledby="browser-pinned-heading">
        <div class="browser-dash-section-head">
          <div>
            <h2 id="browser-pinned-heading">Pinned Shortcuts</h2>
            <p class="browser-dash-sub">Quick-launch sites shown on the top bar. Pin any favorite below or restore starter sites anytime.</p>
          </div>
          <div class="browser-dash-section-actions">
            <button class="btn" type="button" data-dash-act="add-url">+ Add URL</button>
            <button class="btn" type="button" data-dash-act="restore-defaults" hidden>Restore starter sites</button>
          </div>
        </div>
        <div class="browser-pinned-strip" data-role="dash-pinned"></div>
      </section>

      <section class="browser-dash-section browser-dash-favorites" aria-labelledby="browser-favs-heading">
        <div class="browser-dash-section-head">
          <div>
            <h2 id="browser-favs-heading">Web Favorites</h2>
            <p class="browser-dash-sub" data-role="dash-favs-sub">Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.</p>
          </div>
          <div class="browser-dash-section-actions">
            <button class="btn" type="button" data-dash-act="open-library-favs">Open in Library</button>
          </div>
        </div>

        <div class="browser-dash-lists-row">
          <div class="browser-dash-chips" data-role="dash-chips" role="group" aria-label="Filter Web Favorites by category"></div>
          <div class="browser-dash-list-tools">
            <button class="chip" type="button" data-dash-act="list-new">+ New category</button>
            <button class="chip" type="button" data-dash-act="list-rename" hidden>Rename</button>
            <button class="chip" type="button" data-dash-act="list-delete" hidden>Delete</button>
          </div>
        </div>

        <form class="browser-dash-list-form" data-role="dash-list-form" hidden>
          <input class="browser-inline-input" type="text" data-role="dash-list-input" maxlength="${MAX_GROUP_NAME_LENGTH}" placeholder="Category name (e.g. Rap, Study, News)..." aria-label="Favorites category name" />
          <button class="btn btn-primary" type="submit" data-role="dash-list-submit">Add</button>
          <button class="btn" type="button" data-dash-act="list-cancel">Cancel</button>
        </form>

        <div class="browser-dash-controls">
          <input class="browser-inline-input browser-dash-search" type="search" data-role="dash-search" placeholder="Search saved web pages, domains, or categories..." aria-label="Search Web Favorites" />
          <select class="browser-dash-select" data-role="dash-sort" aria-label="Sort Web Favorites">
            <option value="order">My order</option>
            <option value="az">Name (A-Z)</option>
            <option value="site">Site (domain)</option>
          </select>
          <div class="browser-dash-view-toggle" role="group" aria-label="Dashboard layout">
            <button class="btn" type="button" data-dash-view="cards" aria-pressed="true">Cards</button>
            <button class="btn" type="button" data-dash-view="compact" aria-pressed="false">Compact</button>
          </div>
          <button class="btn" type="button" data-dash-act="toggle-select" aria-pressed="false">Select</button>
        </div>

        <div class="browser-dash-bulk" data-role="dash-bulk" hidden>
          <span class="browser-dash-bulk-count" data-role="dash-bulk-count">0 selected</span>
          <button class="btn" type="button" data-dash-act="bulk-all">Select all shown</button>
          <button class="btn" type="button" data-dash-act="bulk-clear">Clear</button>
          <select class="browser-dash-select" data-role="dash-bulk-group" aria-label="Choose category for selected items"></select>
          <button class="btn" type="button" data-dash-act="bulk-add">Add to category</button>
          <button class="btn" type="button" data-dash-act="bulk-remove-group">Remove from category</button>
          <button class="btn browser-dash-danger" type="button" data-dash-act="bulk-delete">Remove selected</button>
          <button class="btn" type="button" data-dash-act="toggle-select">Done</button>
        </div>

        <div class="browser-dash-feedback" data-role="dash-feedback" role="status" aria-live="polite" hidden></div>
        <div class="browser-dash-items" data-role="dash-items"></div>
      </section>
    </div>
  `;

  const el = {
    returnBar: container.querySelector('[data-role="dash-return"]'),
    returnText: container.querySelector('[data-role="dash-return-text"]'),
    pinned: container.querySelector('[data-role="dash-pinned"]'),
    restoreBtn: container.querySelector('[data-dash-act="restore-defaults"]'),
    chips: container.querySelector('[data-role="dash-chips"]'),
    listNew: container.querySelector('[data-dash-act="list-new"]'),
    listRename: container.querySelector('[data-dash-act="list-rename"]'),
    listDelete: container.querySelector('[data-dash-act="list-delete"]'),
    listForm: container.querySelector('[data-role="dash-list-form"]'),
    listInput: container.querySelector('[data-role="dash-list-input"]'),
    listSubmit: container.querySelector('[data-role="dash-list-submit"]'),
    search: container.querySelector('[data-role="dash-search"]'),
    sort: container.querySelector('[data-role="dash-sort"]'),
    viewCards: container.querySelector('[data-dash-view="cards"]'),
    viewCompact: container.querySelector('[data-dash-view="compact"]'),
    selectBtn: container.querySelector('[data-dash-act="toggle-select"]'),
    bulkBar: container.querySelector('[data-role="dash-bulk"]'),
    bulkCount: container.querySelector('[data-role="dash-bulk-count"]'),
    bulkGroup: container.querySelector('[data-role="dash-bulk-group"]'),
    feedback: container.querySelector('[data-role="dash-feedback"]'),
    items: container.querySelector('[data-role="dash-items"]'),
    favsSub: container.querySelector('[data-role="dash-favs-sub"]'),
  };

  el.sort.value = sortMode;

  function setFeedback(text) {
    feedbackText = String(text || '').trim();
    el.feedback.textContent = feedbackText;
    el.feedback.hidden = !feedbackText;
  }

  function allWebFavorites() {
    const state = getState();
    const { names } = favoriteNamesSnapshot();
    const ordered = favoritesInDisplayOrder(state.favorites, { ...state.settings, favoritesSort: 'manual' });
    return ordered
      .filter((item) => item?.id && isWebBookmarkItem(item) && webItemUrl(item))
      .map((item) => withFavoriteName(item, names));
  }

  function filteredWebFavorites(allItems, groups) {
    let items = allItems;
    if (activeCategory === UNCATEGORIZED) {
      items = items.filter((item) => groups.groupsOf(item.id).length === 0);
    } else if (activeCategory && groups.has(activeCategory)) {
      items = items.filter((item) => groups.inGroup(item.id, activeCategory));
    }
    const q = query.trim().toLowerCase();
    if (q) {
      items = items.filter((item) => {
        const listNames = groups.namesOf(item.id).join(' ');
        const hay = `${item.title} ${item.originalTitle || ''} ${webItemUrl(item)} ${listNames}`.toLowerCase();
        return hay.includes(q);
      });
    }
    if (sortMode === 'az') {
      items = [...items].sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true }));
    } else if (sortMode === 'site') {
      items = [...items].sort((a, b) => {
        const hostCmp = shortHost(webItemUrl(a)).localeCompare(shortHost(webItemUrl(b)), undefined, { sensitivity: 'base' });
        if (hostCmp !== 0) return hostCmp;
        return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true });
      });
    }
    return items;
  }

  function renderReturnBar() {
    const st = getBrowserState();
    const hasOpen = Boolean(st?.url);
    el.returnBar.hidden = !hasOpen;
    if (!hasOpen) return;
    const label = st.media_title || st.title || shortHost(st.url);
    const status = st.playing_audio ? 'Playing in background: ' : 'Open page: ';
    el.returnText.textContent = `${status}${label}`;
    el.returnBar.classList.toggle('is-playing', Boolean(st.playing_audio));
  }

  let pinnedArtAbort = null;
  let lastPinnedSig = '';
  let favArtObserver = null;
  const resolvedThumbCache = new Map(); // cacheKey -> relayUrl

  function attachThumbImage(thumbEl, source, signal, cacheKey = '') {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    thumbEl.appendChild(img);
    void loadArtworkImage(img, source, { priority: 40, signal }).then(() => {
      if (!destroyed && !signal?.aborted && img.isConnected) {
        thumbEl.classList.add('has-img');
      }
    }).catch(() => {
      if (cacheKey && resolvedThumbCache.get(cacheKey) === source) {
        resolvedThumbCache.delete(cacheKey);
      }
      img.remove();
    });
  }

  function hydrateThumb(thumbEl, { id, url, rawArt, item = null }, signal) {
    if (!thumbEl?.isConnected || signal?.aborted) return;
    // Respect a custom station picture dropped on this favorite first.
    const custom = item ? artworkSourceFor(item) : '';
    if (custom && isStationImageSource(custom)) {
      attachThumbImage(thumbEl, custom, signal);
      return;
    }
    const cacheKey = `${id || ''}\u0000${url || ''}\u0000${rawArt || ''}`;
    const cachedRelay = resolvedThumbCache.get(cacheKey);
    if (cachedRelay) {
      attachThumbImage(thumbEl, cachedRelay, signal, cacheKey);
      return;
    }
    const proxyItem = {
      id: id || `browser-dash:${url || rawArt}`,
      source: 'browser',
      stream_url: url || '',
      source_url: url || '',
      thumbnail: rawArt || '',
    };
    void resolveArtworkRelay(proxyItem, { priority: 40, signal }).then(() => {
      if (destroyed || signal?.aborted || !thumbEl?.isConnected) return;
      const relayUrl = isArtworkRelayUrl(proxyItem.thumbnail) ? proxyItem.thumbnail.trim() : '';
      if (!relayUrl) return;
      if (resolvedThumbCache.size >= 400) resolvedThumbCache.delete(resolvedThumbCache.keys().next().value);
      resolvedThumbCache.set(cacheKey, relayUrl);
      attachThumbImage(thumbEl, relayUrl, signal, cacheKey);
    }).catch(() => {});
  }

  function renderPinned() {
    const bookmarks = getBookmarks() || [];
    const existingIds = new Set(bookmarks.map((bm) => bm.id));
    const missingStarter = STARTER_IDS.some((id) => !existingIds.has(id));
    el.restoreBtn.hidden = !missingStarter;
    const sig = bookmarks.map((bm) => `${bm.id}\t${bm.title}\t${bm.url}\t${bm.artwork || ''}\t${bm.category || ''}`).join('\n');
    if (sig === lastPinnedSig && el.pinned.children.length > 0) return;
    lastPinnedSig = sig;
    pinnedArtAbort?.abort();
    pinnedArtAbort = null;
    if (!bookmarks.length) {
      el.pinned.innerHTML = '<p class="browser-dash-empty-inline">No pinned shortcuts yet. Click <strong>Restore starter sites</strong> or pin any favorite below.</p>';
      return;
    }
    el.pinned.innerHTML = bookmarks.map((bm) => `
      <div class="browser-pinned-tile" data-bm-id="${esc(bm.id)}" draggable="true">
        <button class="browser-pinned-open" type="button" data-bm-url="${esc(bm.url)}" title="${esc(bm.url)} (drag or Alt+Left/Right to reorder)">
          <span class="browser-pinned-badge" style="--ph-hue:${initialsHue(bm.title || bm.url)}"><span class="browser-pinned-initials">${esc(artworkInitials(bm.title || shortHost(bm.url)))}</span></span>
          <span class="browser-pinned-meta">
            <span class="browser-pinned-title">${esc(bm.title)}</span>
            <span class="browser-pinned-host">${esc(bm.category || shortHost(bm.url))}</span>
          </span>
        </button>
        <button class="browser-pinned-unpin" type="button" data-bm-remove="${esc(bm.id)}" aria-label="Unpin ${esc(bm.title)}" title="Unpin from top bar">\u00d7</button>
      </div>
    `).join('');

    const controller = new AbortController();
    pinnedArtAbort = controller;
    for (let i = 0; i < bookmarks.length; i += 1) {
      const bm = bookmarks[i];
      const badge = el.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape ? CSS.escape(bm.id) : bm.id}"] .browser-pinned-badge`);
      if (!badge || !bm.url) continue;
      hydrateThumb(badge, {
        id: `browser-pin:${bm.id}`,
        url: bm.url,
        rawArt: safeBrowserArtworkUrl(bm.artwork),
      }, controller.signal);
    }
  }

  function renderChips(allItems, groups) {
    const { counts, none } = favoriteGroupCounts(allItems);
    if (activeCategory && activeCategory !== UNCATEGORIZED && !groups.has(activeCategory)) {
      activeCategory = '';
    }
    if (activeCategory === UNCATEGORIZED && (groups.groups.length === 0 || none === 0)) {
      activeCategory = '';
    }
    const countBadge = (n) => (n > 0 ? ` <span class="category-chip-count">${n}</span>` : '');
    const chipsHtml = [
      `<button class="chip category-chip${activeCategory === '' ? ' is-active' : ''}" type="button" data-dash-cat="" aria-pressed="${activeCategory === ''}">All Web${countBadge(allItems.length)}</button>`,
      ...groups.groups.map((g) => {
        const count = counts.get(g.id) || 0;
        const active = activeCategory === g.id;
        return `<button class="chip category-chip${active ? ' is-active' : ''}${count === 0 ? ' is-empty' : ''}" type="button" data-dash-cat="${esc(g.id)}" aria-pressed="${active}" title="${esc(g.name)}">${esc(g.name)}${countBadge(count)}</button>`;
      }),
    ];
    if (groups.groups.length > 0 && (none > 0 || activeCategory === UNCATEGORIZED)) {
      const active = activeCategory === UNCATEGORIZED;
      chipsHtml.push(`<button class="chip category-chip${active ? ' is-active' : ''}${none === 0 ? ' is-empty' : ''}" type="button" data-dash-cat="${UNCATEGORIZED}" aria-pressed="${active}">Uncategorized${countBadge(none)}</button>`);
    }
    el.chips.innerHTML = chipsHtml.join('');

    const isNamed = Boolean(activeCategory && activeCategory !== UNCATEGORIZED && groups.has(activeCategory));
    el.listRename.hidden = !isNamed;
    el.listDelete.hidden = !isNamed;
    el.listNew.disabled = groups.groups.length >= MAX_FAVORITE_GROUPS || groups.locked;
  }

  function renderBulkBar(shownItems, groups) {
    const validIds = new Set(shownItems.map((it) => it.id));
    for (const id of [...selectedIds]) {
      if (!validIds.has(id)) selectedIds.delete(id);
    }
    el.selectBtn.setAttribute('aria-pressed', selectMode ? 'true' : 'false');
    el.selectBtn.classList.toggle('is-on', selectMode);
    el.bulkBar.hidden = !selectMode;
    if (!selectMode) return;
    el.bulkCount.textContent = `${selectedIds.size} selected`;
    const prevVal = el.bulkGroup.value;
    if (groups.groups.length === 0) {
      el.bulkGroup.innerHTML = '<option value="">(Create a category first)</option>';
    } else {
      el.bulkGroup.innerHTML = groups.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
      if (groups.groups.some((g) => g.id === prevVal)) el.bulkGroup.value = prevVal;
    }
  }

  function renderItems(shownItems, groups) {
    artAbort?.abort();
    artAbort = null;
    favArtObserver?.disconnect();
    favArtObserver = null;
    const bookmarks = getBookmarks() || [];
    const pinnedByUrl = new Map(bookmarks.map((bm) => [normalizeUrlKey(bm.url), bm]));

    el.viewCards.setAttribute('aria-pressed', viewMode === 'cards' ? 'true' : 'false');
    el.viewCompact.setAttribute('aria-pressed', viewMode === 'compact' ? 'true' : 'false');
    el.viewCards.classList.toggle('is-on', viewMode === 'cards');
    el.viewCompact.classList.toggle('is-on', viewMode === 'compact');
    el.items.className = `browser-dash-items ${viewMode === 'compact' ? 'is-compact' : 'is-cards'}`;

    if (shownItems.length === 0) {
      const [emptyTitle, emptyMsg] = query.trim()
        ? ['No saved web pages match your search', 'Try a different word or domain, or choose another category.']
        : activeCategory
          ? ['No saved web pages in this category yet', 'Use the Categories button on any favorite or Scan page while browsing.']
          : ['No saved web favorites yet', 'Open a site above and click Favorite (or Scan page on a playlist/channel) to build your dashboard.'];
      el.items.innerHTML = `<div class="browser-dash-empty"><strong class="browser-dash-empty-title">${esc(emptyTitle)}</strong><span class="browser-dash-empty-text">${esc(emptyMsg)}</span></div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    const pendingArt = [];

    for (const item of shownItems) {
      const url = webItemUrl(item);
      const host = shortHost(url);
      const listNames = groups.namesOf(item.id);
      const pinnedBm = pinnedByUrl.get(normalizeUrlKey(url));
      const checked = selectedIds.has(item.id);
      const rawArt = safeBrowserArtworkUrl(item._extra?.artworkUrl || item.thumbnail);

      const card = document.createElement('article');
      card.className = `browser-fav-card${checked ? ' is-selected' : ''}`;
      card.dataset.favId = item.id;

      const tagsHtml = listNames.length
        ? listNames.map((n) => `<span class="browser-fav-tag">${esc(n)}</span>`).join('')
        : '<span class="browser-fav-tag is-none">Uncategorized</span>';

      card.innerHTML = `
        ${selectMode ? `<label class="browser-fav-check"><input type="checkbox" data-fav-select="${esc(item.id)}"${checked ? ' checked' : ''} aria-label="Select ${esc(item.title)}" /></label>` : ''}
        <button class="browser-fav-open" type="button" data-fav-open="${esc(url)}" title="${esc(url)}">
          <span class="browser-fav-thumb" style="--ph-hue:${initialsHue(item.title || host)}">
            <span class="browser-fav-initials">${esc(artworkInitials(item.title || host))}</span>
          </span>
          <span class="browser-fav-body">
            <span class="browser-fav-title">${esc(item.title || host)}</span>
            <span class="browser-fav-host">${esc(host)}</span>
            <span class="browser-fav-tags">${tagsHtml}</span>
          </span>
        </button>
        <div class="browser-fav-actions">
          <button class="browser-fav-act" type="button" data-fav-lists="${esc(item.id)}" aria-haspopup="menu" aria-expanded="false" title="${listNames.length ? esc(`Categories: ${listNames.join(', ')}`) : 'Add to Favorites categories'}">Categories</button>
          <button class="browser-fav-act${pinnedBm ? ' is-pinned' : ''}" type="button" data-fav-pin="${esc(item.id)}" aria-pressed="${Boolean(pinnedBm)}" title="${pinnedBm ? 'Unpin from top shortcuts bar' : 'Pin to top shortcuts bar'}">${pinnedBm ? 'Pinned' : 'Pin'}</button>
          <button class="browser-fav-act" type="button" data-fav-rename="${esc(item.id)}" title="Rename">Rename</button>
          <button class="browser-fav-act is-remove" type="button" data-fav-remove="${esc(item.id)}" aria-label="Remove ${esc(item.title)} from Favorites" title="Remove from Favorites">\u00d7</button>
        </div>
      `;

      if (rawArt || url) {
        pendingArt.push({ card, thumbEl: card.querySelector('.browser-fav-thumb'), id: item.id, url, rawArt, item });
      }
      fragment.appendChild(card);
    }

    el.items.replaceChildren(fragment);

    if (pendingArt.length > 0) {
      const controller = new AbortController();
      artAbort = controller;
      const eagerCount = Math.min(pendingArt.length, 24);
      for (let i = 0; i < eagerCount; i += 1) {
        hydrateThumb(pendingArt[i].thumbEl, pendingArt[i], controller.signal);
      }
      if (pendingArt.length > eagerCount) {
        if (typeof IntersectionObserver === 'function') {
          const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              observer.unobserve(entry.target);
              const spec = entry.target.__dashArtSpec;
              delete entry.target.__dashArtSpec;
              if (spec && !controller.signal.aborted) {
                hydrateThumb(spec.thumbEl, spec, controller.signal);
              }
            }
          }, { rootMargin: '800px 0px' });
          favArtObserver = observer;
          for (let i = eagerCount; i < pendingArt.length; i += 1) {
            pendingArt[i].card.__dashArtSpec = pendingArt[i];
            observer.observe(pendingArt[i].card);
          }
        } else {
          for (let i = eagerCount; i < pendingArt.length; i += 1) {
            hydrateThumb(pendingArt[i].thumbEl, pendingArt[i], controller.signal);
          }
        }
      }
    }
  }

  function render() {
    if (destroyed) return;
    renderReturnBar();
    renderPinned();
    const groups = favoriteGroupsSnapshot();
    const allItems = allWebFavorites();
    const shownItems = filteredWebFavorites(allItems, groups);
    el.favsSub.textContent = allItems.length
      ? `${allItems.length} saved web page${allItems.length === 1 ? '' : 's'} across ${groups.groups.length} ${groups.groups.length === 1 ? 'category' : 'categories'} \u00b7 shared with Library and Tuner.`
      : 'Organize saved web pages, channels, playlists, and streams into categories shared with Library and Tuner.';
    renderChips(allItems, groups);
    renderBulkBar(shownItems, groups);
    renderItems(shownItems, groups);
  }

  function openListForm(mode) {
    const groups = favoriteGroupsSnapshot();
    listFormMode = mode;
    el.listForm.hidden = false;
    el.listSubmit.textContent = mode === 'rename' ? 'Save' : 'Add';
    el.listInput.value = mode === 'rename' ? groups.nameOf(activeCategory) : '';
    el.listInput.focus();
    el.listInput.select();
  }

  function closeListForm() {
    listFormMode = '';
    el.listForm.hidden = true;
    el.listInput.value = '';
  }

  el.listForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (listFormMode === 'rename') {
      const res = renameFavoriteGroup(activeCategory, el.listInput.value);
      if (!res.ok) { setFeedback(res.error); return; }
      closeListForm();
      setFeedback('List renamed.');
      render();
      return;
    }
    const res = createFavoriteGroup(el.listInput.value);
    if (!res.ok) { setFeedback(res.error); return; }
    activeCategory = res.group.id;
    closeListForm();
    setFeedback(`Created list "${res.group.name}".`);
    render();
  });

  el.search.addEventListener('input', () => {
    query = el.search.value;
    render();
  });

  el.sort.addEventListener('change', () => {
    sortMode = el.sort.value;
    savePref(DASHBOARD_SORT_KEY, sortMode);
    render();
  });

  container.addEventListener('click', async (event) => {
    const viewBtn = event.target.closest('[data-dash-view]');
    if (viewBtn) {
      viewMode = viewBtn.dataset.dashView === 'compact' ? 'compact' : 'cards';
      savePref(DASHBOARD_VIEW_KEY, viewMode);
      render();
      return;
    }

    const catBtn = event.target.closest('[data-dash-cat]');
    if (catBtn) {
      activeCategory = catBtn.dataset.dashCat || '';
      closeListForm();
      setFeedback('');
      render();
      return;
    }

    const pinOpen = event.target.closest('[data-bm-url]');
    if (pinOpen) {
      onNavigate?.(pinOpen.dataset.bmUrl);
      return;
    }

    const pinDel = event.target.closest('[data-bm-remove]');
    if (pinDel) {
      await onUnpinBookmark?.(pinDel.dataset.bmRemove);
      render();
      return;
    }

    const favOpen = event.target.closest('[data-fav-open]');
    if (favOpen) {
      if (selectMode) {
        const card = favOpen.closest('[data-fav-id]');
        const id = card?.dataset.favId;
        if (id) {
          if (selectedIds.has(id)) selectedIds.delete(id);
          else selectedIds.add(id);
          render();
        }
        return;
      }
      onNavigate?.(favOpen.dataset.favOpen);
      return;
    }

    const favLists = event.target.closest('[data-fav-lists]');
    if (favLists) {
      event.stopPropagation();
      const id = favLists.dataset.favLists;
      const item = allWebFavorites().find((it) => it.id === id);
      if (item) toggleCategoryMenu(favLists, null, item);
      return;
    }

    const favPin = event.target.closest('[data-fav-pin]');
    if (favPin) {
      event.stopPropagation();
      const id = favPin.dataset.favPin;
      const item = allWebFavorites().find((it) => it.id === id);
      if (!item) return;
      const url = webItemUrl(item);
      const existing = (getBookmarks() || []).find((bm) => normalizeUrlKey(bm.url) === normalizeUrlKey(url));
      if (existing) {
        await onUnpinBookmark?.(existing.id);
        setFeedback(`Unpinned "${item.title}" from the top bar.`);
      } else {
        await onPinUrl?.({
          title: item.title,
          url,
          artwork: item._extra?.artworkUrl || item.thumbnail || '',
          category: 'Web',
        });
        setFeedback(`Pinned "${item.title}" to the top bar.`);
      }
      render();
      return;
    }

    const favRename = event.target.closest('[data-fav-rename]');
    if (favRename) {
      event.stopPropagation();
      const id = favRename.dataset.favRename;
      const item = allWebFavorites().find((it) => it.id === id);
      if (!item || typeof globalThis.prompt !== 'function') return;
      const nextName = globalThis.prompt('Rename favorite:', item.title || '');
      if (nextName == null) return;
      const res = renameFavorite(item.id, nextName);
      if (!res.ok) setFeedback(res.error || 'Could not rename favorite.');
      else setFeedback('Favorite renamed.');
      render();
      return;
    }

    const favRemove = event.target.closest('[data-fav-remove]');
    if (favRemove) {
      event.stopPropagation();
      const id = favRemove.dataset.favRemove;
      removeFavorite(id);
      selectedIds.delete(id);
      setFeedback('Removed from Favorites.');
      render();
      return;
    }

    const actBtn = event.target.closest('[data-dash-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.dashAct;
    if (act === 'return-page') { onReturnToPage?.(); return; }
    if (act === 'add-url') { onOpenAddUrl?.(actBtn); return; }
    if (act === 'restore-defaults') {
      await onRestoreDefaults?.();
      setFeedback('Starter shortcuts restored.');
      render();
      return;
    }
    if (act === 'open-library-favs') { onOpenLibraryFavorites?.(activeCategory); return; }
    if (act === 'list-new') { openListForm('create'); return; }
    if (act === 'list-rename') { openListForm('rename'); return; }
    if (act === 'list-cancel') { closeListForm(); return; }
    if (act === 'list-delete') {
      const groups = favoriteGroupsSnapshot();
      const name = groups.nameOf(activeCategory);
      if (!name) return;
      if (typeof globalThis.confirm === 'function'
          && !globalThis.confirm(`Delete the category "${name}"? Its saved web pages will stay in All Web Favorites.`)) {
        return;
      }
      const res = deleteFavoriteGroup(activeCategory);
      if (!res.ok) setFeedback(res.error);
      else {
        activeCategory = '';
        setFeedback(`Deleted category "${name}". Its favorites were kept.`);
      }
      render();
      return;
    }
    if (act === 'toggle-select') {
      selectMode = !selectMode;
      if (!selectMode) selectedIds.clear();
      setFeedback('');
      render();
      return;
    }
    if (act === 'bulk-all') {
      const groups = favoriteGroupsSnapshot();
      for (const item of filteredWebFavorites(allWebFavorites(), groups)) selectedIds.add(item.id);
      render();
      return;
    }
    if (act === 'bulk-clear') {
      selectedIds.clear();
      render();
      return;
    }
    if (act === 'bulk-add') {
      const groupId = el.bulkGroup.value;
      if (!groupId || selectedIds.size === 0) return;
      let added = 0;
      for (const id of selectedIds) {
        const res = addFavoriteToGroup(id, groupId);
        if (res.ok && res.changed !== false) added += 1;
      }
      const name = favoriteGroupsSnapshot().nameOf(groupId);
      setFeedback(added ? `Added ${added} item${added === 1 ? '' : 's'} to "${name}".` : `Selected items are already in "${name}".`);
      render();
      return;
    }
    if (act === 'bulk-remove-group') {
      const groupId = el.bulkGroup.value;
      if (!groupId || selectedIds.size === 0) return;
      let removed = 0;
      for (const id of selectedIds) {
        const res = removeFavoriteFromGroup(id, groupId);
        if (res.ok && res.changed !== false) removed += 1;
      }
      const name = favoriteGroupsSnapshot().nameOf(groupId);
      setFeedback(`Removed ${removed} item${removed === 1 ? '' : 's'} from "${name}".`);
      render();
      return;
    }
    if (act === 'bulk-delete') {
      if (selectedIds.size === 0) return;
      const count = selectedIds.size;
      if (typeof globalThis.confirm === 'function'
          && !globalThis.confirm(`Remove ${count} selected web favorite${count === 1 ? '' : 's'} from Favorites?`)) {
        return;
      }
      for (const id of [...selectedIds]) removeFavorite(id);
      selectedIds.clear();
      setFeedback(`Removed ${count} favorite${count === 1 ? '' : 's'}.`);
      render();
    }
  });

  container.addEventListener('change', (event) => {
    const cb = event.target.closest('[data-fav-select]');
    if (!cb) return;
    const id = cb.dataset.favSelect;
    if (cb.checked) selectedIds.add(id);
    else selectedIds.delete(id);
    render();
    for (const nextCb of container.querySelectorAll('[data-fav-select]')) {
      if (nextCb.dataset.favSelect === id) {
        nextCb.focus({ preventScroll: true });
        break;
      }
    }
  });

  let draggedTileId = '';
  const clearTileDropMarks = () => {
    for (const node of el.pinned.querySelectorAll('.browser-pinned-tile.is-dragging, .browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after')) {
      node.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
    }
  };
  el.pinned.addEventListener('dragstart', (event) => {
    const tile = event.target.closest('.browser-pinned-tile[data-bm-id]');
    if (!tile || event.target.closest('[data-bm-remove]')) {
      event.preventDefault();
      return;
    }
    draggedTileId = tile.dataset.bmId || '';
    tile.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', draggedTileId);
    }
  });
  el.pinned.addEventListener('dragover', (event) => {
    if (!draggedTileId) return;
    const tile = event.target.closest('.browser-pinned-tile[data-bm-id]');
    if (!tile || tile.dataset.bmId === draggedTileId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = tile.getBoundingClientRect();
    const after = (event.clientX - rect.left) > (rect.width / 2);
    for (const node of el.pinned.querySelectorAll('.browser-pinned-tile.is-drop-before, .browser-pinned-tile.is-drop-after')) {
      if (node !== tile) node.classList.remove('is-drop-before', 'is-drop-after');
    }
    tile.classList.toggle('is-drop-before', !after);
    tile.classList.toggle('is-drop-after', after);
  });
  el.pinned.addEventListener('drop', (event) => {
    if (!draggedTileId) return;
    const tile = event.target.closest('.browser-pinned-tile[data-bm-id]');
    const sourceId = draggedTileId;
    draggedTileId = '';
    const after = Boolean(tile?.classList.contains('is-drop-after'));
    clearTileDropMarks();
    if (!tile || tile.dataset.bmId === sourceId) return;
    event.preventDefault();
    const next = reorderBookmarkList(getBookmarks() || [], sourceId, tile.dataset.bmId, { after });
    if (next) void onReorderBookmarks?.(next);
  });
  el.pinned.addEventListener('dragend', () => {
    draggedTileId = '';
    clearTileDropMarks();
  });
  el.pinned.addEventListener('keydown', (event) => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    const tile = event.target.closest('.browser-pinned-tile[data-bm-id]');
    if (!tile) return;
    const id = tile.dataset.bmId;
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const moved = moveBookmarkByStep(getBookmarks() || [], id, delta);
    if (!moved) return;
    event.preventDefault();
    const item = moved.list[moved.index];
    setFeedback(`Moved "${item.title}" to position ${moved.index + 1} of ${moved.list.length}.`);
    void Promise.resolve(onReorderBookmarks?.(moved.list)).finally(() => {
      const target = el.pinned.querySelector(`.browser-pinned-tile[data-bm-id="${CSS?.escape ? CSS.escape(id) : id}"] .browser-pinned-open`);
      target?.focus?.({ preventScroll: true });
    });
  });

  return {
    render,
    refreshReturnBar: renderReturnBar,
    destroy() {
      destroyed = true;
      closeCategoryMenu({ restoreFocus: false });
      artAbort?.abort();
      artAbort = null;
      favArtObserver?.disconnect();
      favArtObserver = null;
      pinnedArtAbort?.abort();
      pinnedArtAbort = null;
    },
  };
}
