/**
 * Embedded Browser tab powered by an isolated native child WebView2 control.
 *
 * - Home button opens the Master Web Favorites Dashboard (browser-dashboard.js),
 *   synced live with Library > Favorites and Tuner > Favorites.
 * - Top shortcuts bar shows pinned sites with a quick "+" pin button and hover unpin.
 * - Toolbar buttons say clearly what they do: Shield, Scan page, Favorite, and More (...).
 * - Audio keeps playing in the background when switching tabs or viewing Home.
 */

import { addFavorite, getState, saveSettings, subscribe } from '../lib/state.js';
import { BROWSER_YIELD_HOME, stop as stopNativePlayer } from '../lib/player.js';
import { addPlaylistLink } from '../lib/playlists.js';
import {
  addFavoriteToGroup,
  cleanGroupName,
  createFavoriteGroup,
  FAVORITE_GROUPS_EVENT,
  getFavoriteGroups,
  MAX_GROUP_NAME_LENGTH,
} from '../lib/favorite-groups.js';
import {
  browserAction,
  browserFilters,
  syncBrowserFullscreenMode,
  canonicalWebUrl,
  fetchBrowserBookmarks,
  fetchBrowserState,
  getBrowserState,
  isWebBookmarkItem,
  makeBrowserFavoriteItem,
  moveBookmarkByStep,
  removeBrowserBookmark,
  reorderBookmarkList,
  reorderBrowserBookmarks,
  restoreDefaultBrowserBookmarks,
  safeBrowserArtworkUrl,
  saveBrowserBookmark,
  setBrowserTabOpen,
  shortStableHash,
  subscribeBrowserState,
  webItemUrl,
  webUrlComparisonKey,
} from '../lib/browser-client.js';
import { isArtworkRelayUrl, loadArtworkImage, resolveArtworkRelay } from '../lib/artwork.js';
import { createBrowserDashboard } from './browser-dashboard.js';

let activeCleanup = null;
let activeShowHome = null;
let pendingFilterChange = null;
let preferHomeView = true;
const NEW_GROUP_VALUE = '__new__';

subscribe(BROWSER_YIELD_HOME, () => {
  preferHomeView = true;
  activeShowHome?.();
});

function paintFullscreenButtons(panel, mode) {
  for (const button of panel.querySelectorAll('[data-fullscreen-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.fullscreenMode === mode));
  }
}

export function bindFullscreenButtons(panel) {
  const sync = settings => paintFullscreenButtons(panel, settings.browserVideoFullscreen);
  const choose = event => {
    const mode = event.target.dataset?.fullscreenMode;
    if (!mode) return;
    if (mode === getState().settings.browserVideoFullscreen) void syncBrowserFullscreenMode(mode);
    else saveSettings({ browserVideoFullscreen: mode });
  };
  panel.addEventListener('click', choose);
  const unsubscribe = subscribe('settings-change', sync);
  sync(getState().settings);
  void syncBrowserFullscreenMode(getState().settings.browserVideoFullscreen);
  return () => {
    panel.removeEventListener('click', choose);
    unsubscribe();
  };
}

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

function hasOpenAppOverlay(doc) {
  if (!doc) return false;
  if (doc.querySelector('.modal-backdrop, .category-menu, .layout-popover')) return true;
  const app = doc.getElementById?.('app');
  if (app?.classList?.contains('has-video') && !app.classList.contains('is-mpv')) return true;
  if (doc.querySelector('.drop-hint:not([hidden]), .persistence-notice:not([hidden]), .favorite-undo-toast:not([hidden])')) return true;
  try {
    if (doc.querySelector('[popover]:popover-open')) return true;
  } catch (_) {
    // Older/fake DOM without :popover-open selector support.
  }
  return false;
}

function buildGroupOptions(selectedValue = '') {
  const groups = getFavoriteGroups();
  const opts = [
    `<option value=""${selectedValue === '' ? ' selected' : ''}>All Favorites (uncategorized)</option>`,
    ...groups.map((g) => `<option value="${esc(g.id)}"${selectedValue === g.id ? ' selected' : ''}>${esc(g.name)}</option>`),
    `<option value="${NEW_GROUP_VALUE}"${selectedValue === NEW_GROUP_VALUE ? ' selected' : ''}>+ New category...</option>`,
  ];
  return opts.join('');
}

function resolveTargetGroupId(selectValue, newNameInput) {
  if (!selectValue) return { ok: true, groupId: '', groupName: '' };
  if (selectValue !== NEW_GROUP_VALUE) {
    const found = getFavoriteGroups().find((g) => g.id === selectValue);
    return found
      ? { ok: true, groupId: found.id, groupName: found.name }
      : { ok: true, groupId: '', groupName: '' };
  }
  const cleanName = cleanGroupName(newNameInput || '').slice(0, MAX_GROUP_NAME_LENGTH);
  if (!cleanName) return { ok: false, error: 'Enter a name for the new category.' };
  const existing = getFavoriteGroups().find((g) => g.name.toLowerCase() === cleanName.toLowerCase());
  if (existing) return { ok: true, groupId: existing.id, groupName: existing.name };
  const created = createFavoriteGroup(cleanName);
  if (!created?.ok || !created.group?.id) {
    return { ok: false, error: created?.error || 'Could not create category.' };
  }
  return { ok: true, groupId: created.group.id, groupName: created.group.name };
}

function isUrlFavorited(url) {
  const key = normalizeUrlKey(url);
  if (!key) return false;
  return getState().favorites.some((item) => isWebBookmarkItem(item) && normalizeUrlKey(webItemUrl(item)) === key);
}

const SHIELD_HINT = 'Click to toggle Shield \u00b7 Right-click for ABP filter lists';

function shieldTooltip({ filter_list_count: lists = 0, active_rule_count: rules = 0 }) {
  if (!lists && !rules) return SHIELD_HINT;
  return `${SHIELD_HINT}\n${lists} ${lists === 1 ? 'list' : 'lists'} \u00b7 ${rules.toLocaleString()} active rules`;
}

function ruleCounts({ network_rules, cosmetic_rules, ignored_rules }) {
  const ignored = ignored_rules ? ` \u00b7 ${ignored_rules.toLocaleString()} ignored` : '';
  return `${network_rules.toLocaleString()} network \u00b7 ${cosmetic_rules.toLocaleString()} cosmetic${ignored}`;
}

async function readFilterFile(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Filter lists cannot exceed 5 MiB.');
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    return { title: file.name, content };
  } catch (_) {
    throw new Error('Choose a UTF-8 plain text filter file.');
  }
}

function renderShieldFilters(panel, initial, current) {
  panel.innerHTML = `
    <div class="browser-filters">
      <div class="browser-filter-summary">
        <div><h4>Active ABP rules</h4><span data-filter="counts"></span></div>
        <label class="browser-check-row"><input type="checkbox" data-filter="builtin">Built-in ad &amp; tracker list</label>
      </div>
      <form data-filter="add">
        <label for="browser-filter-url">Add public ABP list URL</label>
        <div class="browser-filter-actions">
          <input class="browser-inline-input" type="text" inputmode="url" autocomplete="off" spellcheck="false"
            id="browser-filter-url" data-filter="url" placeholder="https://example.org/filters.txt"
            aria-describedby="browser-filter-hint" required>
          <button type="submit" class="btn btn-primary">Add list</button>
          <button type="button" class="btn" data-filter="import">Import .txt file</button>
          <input type="file" data-filter="file" aria-label="Filter file" accept=".txt,.list,text/plain" hidden>
        </div>
        <small id="browser-filter-hint">Use a direct link, a GitHub file link or FutaGuard/LowTechFilter. Up to 5 MiB per list.</small>
      </form>
      <section>
        <h4>Quick-add starter lists</h4>
        <div class="browser-filter-actions" data-filter="presets"></div>
      </section>
      <section>
        <div class="browser-filter-actions">
          <h4>Subscribed lists</h4>
          <button type="button" class="btn" data-filter="all">Update all lists</button>
        </div>
        <div data-filter="lists"></div>
      </section>
      <section>
        <label for="browser-filter-custom">Custom ABP rules</label>
        <textarea id="browser-filter-custom" data-filter="custom" rows="5" spellcheck="false" autocapitalize="off"
          placeholder="||ads.example.com^&#10;@@||allowed.example.com^&#10;example.com##.ad-slot"></textarea>
        <div class="browser-filter-actions">
          <small>One rule per line, up to 64 KiB.</small>
          <button type="button" class="btn btn-primary" data-filter="save">Save rules</button>
        </div>
      </section>
      <div class="browser-save-feedback" id="browser-filter-feedback" data-filter="feedback" role="status"></div>
    </div>
  `;
  const field = name => panel.querySelector(`[data-filter="${name}"]`);
  const url = field('url');
  const file = field('file');
  const custom = field('custom');
  const feedback = field('feedback');
  const builtin = field('builtin');
  let data = initial;
  let busy = false;

  // Keep both editors mounted across list operations, including failed downloads.
  function paint() {
    field('counts').textContent = ruleCounts(data.totals);
    builtin.checked = data.builtin_enabled;
    field('all').disabled = !data.lists.some(item => item.enabled && item.url);
    field('presets').innerHTML = data.presets.map(preset => {
      const added = data.lists.some(item => item.url === preset.url);
      return `<button class="btn" type="button" data-preset="${esc(preset.id)}" title="${esc(preset.url)}"
        ${added ? 'disabled' : ''}>${esc(preset.title)}${added ? ' \u00b7 Added' : ''}</button>`;
    }).join('');
    field('lists').innerHTML = data.lists.map(item => {
      const title = esc(item.title);
      const id = esc(item.id);
      const updated = item.updated_at ? new Date(item.updated_at).toLocaleString() : '';
      const summary = item.missing ? (item.url ? 'Refresh to download this list.' : 'File missing. Import it again.')
        : `${ruleCounts(item)} \u00b7 Updated ${updated}`;
      return `<div class="browser-filter-row">
        <div>
          <label class="browser-check-row"><input type="checkbox" data-toggle="${id}" ${item.enabled ? 'checked' : ''}>
            <strong>${title}</strong></label>
          <small>${esc(item.url || 'Local file')}</small><small>${esc(summary)}</small>
        </div>
        <div class="browser-filter-actions">
          ${item.url ? `<button class="btn" type="button" data-refresh="${id}" aria-label="Refresh ${title}">Refresh</button>` : ''}
          <button class="btn" type="button" data-remove="${id}" aria-label="Remove ${title}">Remove</button>
        </div>
      </div>`;
    }).join('') || '<small>No lists added yet.</small>';
    for (const button of panel.querySelectorAll('[data-preset]')) {
      const preset = data.presets.find(item => item.id === button.dataset.preset);
      button.addEventListener('click', () => run('add-url', { url: preset.url, title: preset.title }));
    }
    for (const box of panel.querySelectorAll('[data-toggle]')) {
      box.addEventListener('change', () => run('toggle', { id: box.dataset.toggle, enabled: box.checked }));
    }
    for (const action of ['refresh', 'remove']) {
      for (const button of panel.querySelectorAll(`[data-${action}]`)) {
        button.addEventListener('click', () => run(action, { id: button.dataset[action] }));
      }
    }
  }

  async function run(action, payload, selectedFile = null) {
    if (busy) return;
    busy = true;
    const focused = document.activeElement;
    const controls = [...panel.querySelectorAll('input, button, textarea')].filter(node => !node.disabled);
    for (const node of controls) node.disabled = true;
    feedback.classList.remove('is-error');
    feedback.textContent = action === 'refresh' ? 'Updating lists\u2026' : 'Saving\u2026';
    const editor = action === 'custom' ? custom : action === 'add-url' && !payload.title ? url : null;
    for (const node of [url, custom]) {
      node.removeAttribute('aria-invalid');
      node.removeAttribute('aria-errormessage');
    }
    const change = selectedFile
      ? readFilterFile(selectedFile).then(body => browserFilters(action, body))
      : browserFilters(action, payload);
    pendingFilterChange = change;
    try {
      data = await change;
      if (!current()) return;
      if (editor === url) url.value = '';
      feedback.textContent = action === 'custom' ? 'Custom rules saved.' : 'Shield filters updated.';
    } catch (error) {
      if (!current()) return;
      feedback.textContent = error.message || 'Could not update Shield filters.';
      feedback.classList.add('is-error');
      editor?.setAttribute('aria-invalid', 'true');
      editor?.setAttribute('aria-errormessage', 'browser-filter-feedback');
      if (action === 'refresh' && !payload.id) {
        try { data = await browserFilters(); } catch (_) { /* Keep the last known counts. */ }
      }
    } finally {
      if (pendingFilterChange === change) pendingFilterChange = null;
      busy = false;
      if (current()) {
        for (const node of controls) node.disabled = false;
        paint();
        if (document.activeElement === document.body || !document.activeElement) {
          const id = payload.id;
          const replacement = id && panel.querySelector(`[data-${action}="${id}"]`);
          const invalid = editor?.hasAttribute('aria-invalid') && editor;
          (invalid || replacement || (focused?.isConnected && focused) || editor || url).focus();
        }
      }
    }
  }

  field('add').addEventListener('submit', event => {
    event.preventDefault();
    void run('add-url', { url: url.value.trim() });
  });
  field('import').addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const selected = file.files?.[0];
    file.value = '';
    if (selected) void run('import-text', {}, selected);
  });
  builtin.addEventListener('change', () => run('toggle', { builtin_enabled: builtin.checked }));
  field('all').addEventListener('click', () => run('refresh', {}));
  field('save').addEventListener('click', () => run('custom', { content: custom.value }));
  custom.value = data.custom_rules;
  paint();
  url.focus();
}

export function renderBrowser(host, options = {}) {
  activeCleanup?.();

  let disposed = false;
  let bookmarks = [];
  let showingStart = !options?.url && (preferHomeView || !getBrowserState().url);
  let activePanel = ''; // '' | 'save' | 'collect' | 'more' | 'filters'
  let savePanelCustomMode = false;
  let panelSeq = 0;
  let panelArtAbort = null;
  let panelTriggerEl = null;
  let overlayHidden = false;
  let previewUrl = '';
  let lastBoundsKey = '';
  let inspectedPage = null;
  let collectedData = null;

  host.innerHTML = `
    <section class="browser-shell" aria-label="Web Browser">
      <div class="browser-toolbar">
        <div class="browser-nav-group">
          <button class="browser-tool-btn" type="button" data-act="back" aria-label="Back" title="Back" disabled>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="forward" aria-label="Forward" title="Forward" disabled>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="reload" aria-label="Reload" title="Reload">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
          </button>
          <button class="browser-tool-btn" type="button" data-act="home" aria-label="Web Favorites Dashboard (Home)" title="Web Favorites Dashboard (Home)" aria-pressed="false">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>
          </button>
        </div>

        <form class="browser-address-form" data-role="address-form">
          <input
            class="browser-address-input"
            type="text"
            data-role="address-input"
            placeholder="Enter a web address (youtube.com, somafm.com, pluto.tv, ...)"
            autocomplete="off"
            spellcheck="false"
            aria-label="Web address"
          />
          <button class="browser-go-btn" type="submit">Go</button>
        </form>

        <div class="browser-action-group">
          <button class="browser-pill-btn is-on" type="button" data-act="adblock" aria-pressed="true" title="${SHIELD_HINT}">
            <span data-role="shield-label">Shield</span>
          </button>
          <button class="browser-pill-btn" type="button" data-act="collect-open" title="Scan this webpage for video, audio, and playlist links to save to Favorites">
            Scan page
          </button>
          <button class="browser-pill-btn browser-save-btn" type="button" data-act="save-open" title="Save this page to Web Favorites or pin to the top shortcuts bar">
            <span data-role="fav-btn-label">\u2606 Favorite</span>
          </button>
          <button class="browser-tool-btn" type="button" data-act="more-open" aria-label="Browser options" title="Browser options (Shield filters, cookies, shortcuts, custom URL)" aria-haspopup="dialog">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
          </button>
        </div>
      </div>

      <div class="browser-bookmarks-bar" data-role="bookmarks-bar" aria-label="Pinned shortcuts"></div>

      <div class="browser-status-line" data-role="status-line" role="status" aria-live="polite" hidden></div>

      <div class="browser-viewport" id="browser-viewport" data-role="viewport">
        <div class="browser-start" data-role="start-screen"></div>

        <div class="browser-preview-layer" data-role="preview-layer" hidden>
          <img class="browser-preview-img" data-role="preview-img" alt="" />
          <div class="browser-preview-scrim">
            <span data-role="preview-caption">Browser keeps playing behind overlay</span>
          </div>
        </div>

        <div class="browser-save-overlay" data-role="panel-overlay" hidden>
          <div class="browser-save-card" data-role="panel-card" role="dialog" aria-modal="true" aria-labelledby="browser-panel-title">
            <div class="browser-save-head">
              <h3 id="browser-panel-title" data-role="panel-title">Save to Favorites</h3>
              <button class="icon-btn" type="button" data-act="panel-close" aria-label="Close">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div class="browser-save-body" data-role="panel-body"></div>
          </div>
        </div>
      </div>
    </section>
  `;

  const el = {
    back: host.querySelector('[data-act="back"]'),
    forward: host.querySelector('[data-act="forward"]'),
    reload: host.querySelector('[data-act="reload"]'),
    home: host.querySelector('[data-act="home"]'),
    addressForm: host.querySelector('[data-role="address-form"]'),
    addressInput: host.querySelector('[data-role="address-input"]'),
    adblock: host.querySelector('[data-act="adblock"]'),
    shieldLabel: host.querySelector('[data-role="shield-label"]'),
    collectOpen: host.querySelector('[data-act="collect-open"]'),
    saveOpen: host.querySelector('[data-act="save-open"]'),
    favBtnLabel: host.querySelector('[data-role="fav-btn-label"]'),
    moreOpen: host.querySelector('[data-act="more-open"]'),
    bookmarksBar: host.querySelector('[data-role="bookmarks-bar"]'),
    statusLine: host.querySelector('[data-role="status-line"]'),
    viewport: host.querySelector('[data-role="viewport"]'),
    startScreen: host.querySelector('[data-role="start-screen"]'),
    previewLayer: host.querySelector('[data-role="preview-layer"]'),
    previewImg: host.querySelector('[data-role="preview-img"]'),
    previewCaption: host.querySelector('[data-role="preview-caption"]'),
    panelOverlay: host.querySelector('[data-role="panel-overlay"]'),
    panelCard: host.querySelector('[data-role="panel-card"]'),
    panelTitle: host.querySelector('[data-role="panel-title"]'),
    panelBody: host.querySelector('[data-role="panel-body"]'),
    panelClose: host.querySelector('[data-act="panel-close"]'),
  };

  function setStatus(message, isError = false) {
    const text = String(message || '').trim();
    el.statusLine.textContent = text;
    el.statusLine.classList.toggle('is-error', Boolean(isError && text));
    el.statusLine.hidden = !text;
    syncNativeBounds();
  }

  function renderBookmarks() {
    const chipsHtml = bookmarks.map((bm) => `
      <span class="browser-bm-chip" data-bm-id="${esc(bm.id)}" draggable="true">
        <button class="browser-bm-open" type="button" data-bm-url="${esc(bm.url)}" title="${esc(bm.url)} (drag or Alt+Left/Right to reorder)">${esc(bm.title)}</button>
        <button class="browser-bm-del" type="button" data-bm-remove="${esc(bm.id)}" aria-label="Unpin ${esc(bm.title)}" title="Unpin shortcut">\u00d7</button>
      </span>
    `).join('');
    const pinTitle = showingStart || !getBrowserState().url
      ? 'Add a shortcut to the top bar'
      : 'Pin the current page to the top shortcuts bar';
    el.bookmarksBar.innerHTML = `${chipsHtml}<button class="browser-bm-add" type="button" data-act="pin-current" title="${esc(pinTitle)}" aria-label="${esc(pinTitle)}">+ Pin</button>`;
    dashboard.render();
  }

  let reorderSeq = 0;
  async function commitBookmarkOrder(nextList, { focusSelector = '', movedId = '' } = {}) {
    if (!Array.isArray(nextList) || !nextList.length) return;
    const prev = bookmarks;
    const seq = ++reorderSeq;
    bookmarks = nextList;
    renderBookmarks();
    if (focusSelector && movedId) {
      const target = el.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape ? CSS.escape(movedId) : movedId}"] ${focusSelector}`);
      target?.focus?.({ preventScroll: true });
    }
    try {
      const saved = await reorderBrowserBookmarks(nextList.map((item) => item.id));
      if (!disposed && seq === reorderSeq && Array.isArray(saved) && saved.length) {
        bookmarks = saved;
        renderBookmarks();
        if (focusSelector && movedId) {
          const target = el.bookmarksBar.querySelector(`[data-bm-id="${CSS?.escape ? CSS.escape(movedId) : movedId}"] ${focusSelector}`);
          target?.focus?.({ preventScroll: true });
        }
      }
    } catch (err) {
      if (!disposed && seq === reorderSeq) {
        bookmarks = prev;
        renderBookmarks();
        setStatus(err?.message || 'Could not save pin order.', true);
      }
    }
  }

  function syncFavoriteButton(st = getBrowserState()) {
    const saved = !showingStart && Boolean(st?.url) && isUrlFavorited(st.url);
    el.favBtnLabel.textContent = saved ? '\u2605 Favorited' : '\u2606 Favorite';
    el.saveOpen.classList.toggle('is-fav', saved);
    el.saveOpen.setAttribute('aria-pressed', saved ? 'true' : 'false');
    el.collectOpen.disabled = showingStart || !st?.url;
    el.home.classList.toggle('is-active', showingStart);
    el.home.setAttribute('aria-pressed', showingStart ? 'true' : 'false');
  }

  function syncUiFromState(st) {
    if (disposed || !st) return;
    el.back.disabled = !st.can_go_back;
    el.forward.disabled = !st.can_go_forward;
    el.reload.title = st.loading ? 'Stop loading' : 'Reload';
    el.reload.setAttribute('aria-label', st.loading ? 'Stop loading' : 'Reload');

    if (document.activeElement !== el.addressInput) {
      el.addressInput.value = showingStart ? '' : (st.url || '');
    }

    const shieldOn = st.adblock !== false;
    el.adblock.classList.toggle('is-on', shieldOn);
    el.adblock.setAttribute('aria-pressed', shieldOn ? 'true' : 'false');
    el.adblock.title = shieldTooltip(st);
    const blocked = Number(st.blocked_count) || 0;
    el.shieldLabel.textContent = shieldOn && blocked > 0 ? `Shield (${blocked})` : 'Shield';

    syncFavoriteButton(st);

    if (st.error) {
      setStatus(st.error, true);
    } else if (!st.available) {
      setStatus('Embedded Browser runs inside the Windows desktop app window.', false);
    } else if (el.statusLine.textContent && !el.statusLine.classList.contains('is-error')) {
      setStatus('');
    }

    const showStart = showingStart || (!st.url && !activePanel);
    el.startScreen.hidden = !showStart;
    if (showStart) dashboard.refreshReturnBar();
    const showPreview = !showStart && (overlayHidden || Boolean(activePanel));
    el.previewLayer.hidden = !showPreview;
    if (showPreview && previewUrl && el.previewImg.getAttribute('src') !== previewUrl) {
      el.previewImg.src = previewUrl;
      el.previewImg.hidden = false;
    } else if (!previewUrl) {
      el.previewImg.hidden = true;
    }
    el.previewCaption.textContent = st.playing_audio
      ? 'Browser audio keeps playing behind this dialog'
      : 'Browser paused behind overlay';
  }

  function syncNativeBounds(force = false) {
    if (disposed) return;
    const st = getBrowserState();
    const visible = Boolean(st.available) && !showingStart && Boolean(st.url) && !overlayHidden && !activePanel;
    const rect = el.viewport.getBoundingClientRect();
    const vw = Math.max(1, Math.round(window.innerWidth || document.documentElement.clientWidth || 1));
    const vh = Math.max(1, Math.round(window.innerHeight || document.documentElement.clientHeight || 1));
    const payload = {
      action: 'bounds',
      left: Math.max(0, Math.round(rect.left)),
      top: Math.max(0, Math.round(rect.top)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
      viewport_w: vw,
      viewport_h: vh,
      visible,
    };
    const key = `${payload.left},${payload.top},${payload.width},${payload.height},${payload.viewport_w},${payload.viewport_h},${payload.visible}`;
    if (!force && key === lastBoundsKey) return;
    lastBoundsKey = key;
    void browserAction(payload).catch(() => {});
  }

  async function hideForOverlay() {
    const st = getBrowserState();
    if (st.available && st.ready && st.url && !showingStart) {
      try {
        const res = await browserAction({ action: 'capture_preview' });
        // The overlay (or panel) may have closed while the snapshot was taken:
        // a late preview must not cover the live page again.
        if (!disposed && (overlayHidden || activePanel) && res?.preview) {
          previewUrl = res.preview;
        }
      } catch (_) {}
    }
    syncUiFromState(getBrowserState());
    syncNativeBounds(true);
  }

  function checkAppOverlays() {
    if (disposed) return;
    const nextHidden = hasOpenAppOverlay(document);
    if (nextHidden === overlayHidden) return;
    overlayHidden = nextHidden;
    if (overlayHidden) {
      void hideForOverlay();
    } else {
      if (!activePanel) {
        previewUrl = '';
        el.previewImg.removeAttribute('src');
        el.previewImg.hidden = true;
      }
      syncUiFromState(getBrowserState());
      syncNativeBounds(true);
    }
  }

  function showPanel(visible) {
    el.panelOverlay.hidden = !visible;
    for (const node of [host.querySelector('.browser-toolbar'), el.bookmarksBar, el.startScreen]) {
      if (node) node.inert = visible;
    }
  }

  function closePanel({ restoreFocus = true } = {}) {
    if (!activePanel) return;
    panelSeq += 1;
    panelArtAbort?.abort();
    panelArtAbort = null;
    activePanel = '';
    savePanelCustomMode = false;
    showPanel(false);
    el.panelCard.classList.remove('is-wide');
    if (!overlayHidden) {
      previewUrl = '';
      el.previewImg.removeAttribute('src');
      el.previewImg.hidden = true;
    }
    syncUiFromState(getBrowserState());
    syncNativeBounds(true);
    const trigger = panelTriggerEl;
    panelTriggerEl = null;
    if (restoreFocus && trigger?.isConnected) {
      try { trigger.focus(); } catch (_) {}
    }
  }

  async function navigateTo(rawUrl) {
    const target = String(rawUrl || '').trim();
    if (!target) return;
    setStatus('');
    if (getState().currentItem) stopNativePlayer();
    preferHomeView = false;
    showingStart = false;
    activePanel = '';
    savePanelCustomMode = false;
    showPanel(false);
    el.panelCard.classList.remove('is-wide');
    try {
      const next = await browserAction({ action: 'navigate', url: target });
      syncUiFromState(next || getBrowserState());
      syncNativeBounds(true);
    } catch (err) {
      setStatus(err?.message || 'Could not open that web address.', true);
    }
  }

  function bindGroupSelector(container, suggestedNewName = '') {
    const select = container.querySelector('[data-role="fav-group-select"]');
    const newInput = container.querySelector('[data-role="fav-group-new"]');
    const sync = () => {
      if (!select || !newInput) return;
      const isNew = select.value === NEW_GROUP_VALUE;
      newInput.hidden = !isNew;
      if (isNew && !newInput.value && suggestedNewName) {
        newInput.value = cleanGroupName(suggestedNewName).slice(0, MAX_GROUP_NAME_LENGTH);
      }
      if (isNew) newInput.focus();
    };
    select?.addEventListener('change', sync);
    sync();
    return {
      resolve: () => resolveTargetGroupId(select?.value || '', newInput?.value || ''),
      refreshOptions: (selectedId = '') => {
        if (!select) return;
        select.innerHTML = buildGroupOptions(selectedId);
        if (newInput) { newInput.value = ''; newInput.hidden = true; }
      },
    };
  }

  function renderSavePanel() {
    const st = getBrowserState();
    const page = savePanelCustomMode
      ? { url: '', title: '', artwork: '', streams: [] }
      : (inspectedPage || { url: st.url, title: st.title, artwork: st.artwork || st.favicon, streams: [] });
    const streams = Array.isArray(page.streams) ? page.streams : [];
    const pinDefaultChecked = savePanelCustomMode ? '' : '';
    el.panelTitle.textContent = savePanelCustomMode ? 'Add Web URL to Favorites' : 'Save to Favorites';
    el.panelCard.classList.remove('is-wide');
    el.panelBody.innerHTML = `
      <form class="browser-save-form" data-role="save-form">
        <label class="browser-field">
          <span>Name</span>
          <input type="text" data-role="save-title" value="${esc(page.title || shortHost(page.url))}" placeholder="Site or channel name" maxlength="160" required />
        </label>
        <label class="browser-field">
          <span>Address</span>
          <input type="text" data-role="save-url" value="${esc(page.url)}" placeholder="https://example.com/" maxlength="2048" required />
        </label>
        <div class="browser-field-row">
          <label class="browser-field">
            <span>Type</span>
            <select data-role="save-category">
              <option value="Video" selected>Video</option>
              <option value="Music">Music</option>
              <option value="Radio">Radio</option>
              <option value="TV">TV</option>
              <option value="Web">Web page</option>
            </select>
          </label>
          <label class="browser-field">
            <span>Category</span>
            <select data-role="fav-group-select">${buildGroupOptions('')}</select>
          </label>
        </div>
        <input class="browser-inline-input" type="text" data-role="fav-group-new" placeholder="New category name (e.g. Rap, News, Study)..." maxlength="${MAX_GROUP_NAME_LENGTH}" hidden />
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-favorite" checked />
          <span>Save to Web Favorites (also available in Library &amp; Tuner)</span>
        </label>
        <label class="browser-check-row">
          <input type="checkbox" data-role="save-bookmark"${pinDefaultChecked} />
          <span>Pin to top shortcuts bar</span>
        </label>
        <div class="browser-save-actions">
          <button class="btn btn-primary" type="submit">Save</button>
          <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
        </div>
      </form>
      ${streams.length ? `
        <div class="browser-detected-streams">
          <h4>Direct stream found on this page</h4>
          <p class="browser-detected-hint">Direct streams play in the native player with full EQ, Recorder, and Tuner support.</p>
          <div class="browser-stream-list">
            ${streams.map((s, idx) => `
              <div class="browser-stream-row">
                <span class="browser-stream-url" title="${esc(s.url)}">${esc(s.url)}</span>
                <button class="btn" type="button" data-act="save-stream" data-stream-index="${idx}">Add to My Playlists</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
      <div class="browser-save-feedback" data-role="save-feedback" role="status" aria-live="polite"></div>
    `;

    const form = el.panelBody.querySelector('[data-role="save-form"]');
    const feedback = el.panelBody.querySelector('[data-role="save-feedback"]');
    const groupPicker = bindGroupSelector(el.panelBody, shortHost(page.url));
    let lastSavedGroupId = '';

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const title = form.querySelector('[data-role="save-title"]').value.trim();
      const url = form.querySelector('[data-role="save-url"]').value.trim();
      const category = form.querySelector('[data-role="save-category"]').value;
      const pinFav = form.querySelector('[data-role="save-favorite"]').checked;
      const addBm = form.querySelector('[data-role="save-bookmark"]').checked;
      if (!pinFav && !addBm) {
        feedback.textContent = 'Select at least one destination (Favorites or top shortcuts bar).';
        return;
      }
      if (!url) {
        feedback.textContent = 'Enter a web address first.';
        return;
      }
      const validUrl = canonicalWebUrl(url);
      if (!validUrl) {
        feedback.textContent = 'Enter a public http:// or https:// web address.';
        return;
      }
      try {
        let groupNote = '';
        if (pinFav) {
          if (!title) {
            feedback.textContent = 'Enter a name first.';
            return;
          }
          const resolved = groupPicker.resolve();
          if (!resolved.ok) {
            feedback.textContent = resolved.error;
            return;
          }
          const samePage = Boolean(page.url) && normalizeUrlKey(validUrl) === normalizeUrlKey(page.url);
          const sameState = Boolean(st.url) && normalizeUrlKey(validUrl) === normalizeUrlKey(st.url);
          const matchedArt = samePage
            ? (page.artwork || (sameState ? st.artwork : '') || '')
            : (sameState ? (st.artwork || '') : '');
          const favItem = makeBrowserFavoriteItem({ title, url: validUrl, artwork: matchedArt, category });
          if (!favItem) {
            feedback.textContent = 'Enter a public http:// or https:// web address.';
            return;
          }
          addFavorite(favItem);
          if (resolved.groupId) {
            addFavoriteToGroup(favItem.id, resolved.groupId);
            groupPicker.refreshOptions(resolved.groupId);
            lastSavedGroupId = resolved.groupId;
            groupNote = ` in "${resolved.groupName}"`;
          } else {
            lastSavedGroupId = '';
          }
        }
        if (addBm) {
          const samePage = Boolean(page.url) && normalizeUrlKey(validUrl) === normalizeUrlKey(page.url);
          const sameState = Boolean(st.url) && normalizeUrlKey(validUrl) === normalizeUrlKey(st.url);
          const matchedArt = samePage
            ? (page.artwork || (sameState ? st.artwork : '') || '')
            : (sameState ? (st.artwork || '') : '');
          const res = await saveBrowserBookmark({ title, url: validUrl, artwork: matchedArt, category });
          if (Array.isArray(res?.bookmarks)) {
            bookmarks = res.bookmarks;
            renderBookmarks();
          }
        }
        syncFavoriteButton();
        dashboard.render();
        feedback.textContent = pinFav && addBm
          ? `Saved to Favorites${groupNote} and pinned to top bar.`
          : (pinFav ? `Saved to Favorites${groupNote}.` : 'Pinned to top shortcuts bar.');
      } catch (err) {
        feedback.textContent = err?.message || 'Could not save.';
      }
    });

    el.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener('click', () => {
      closePanel();
      options.openFavorites?.(lastSavedGroupId);
    });

    for (const btn of el.panelBody.querySelectorAll('[data-act="save-stream"]')) {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.streamIndex);
        const stream = streams[idx];
        if (!stream) return;
        btn.disabled = true;
        try {
          const mediaType = stream.kind === 'audio' ? 'radio' : 'tv';
          await addPlaylistLink({
            url: stream.url,
            name: page.title || shortHost(stream.url),
            kind: 'stream',
            defaultType: mediaType,
          });
          feedback.textContent = 'Direct stream added to Library > My Playlists.';
        } catch (err) {
          feedback.textContent = err?.message || 'Could not add stream.';
        } finally {
          btn.disabled = false;
        }
      });
    }
  }

  function renderMorePanel() {
    el.panelTitle.textContent = 'Browser Options';
    el.panelCard.classList.remove('is-wide');
    el.panelBody.innerHTML = `
      <div class="browser-more-list">
        <button class="browser-more-item" type="button" data-more-act="filters">
          <strong>Shield filters (ABP)\u2026</strong>
          <span>Manage public lists, import a file or write custom rules.</span>
        </button>
        <div class="browser-video-fullscreen">
          <strong>Video full screen</strong>
          <div role="group" aria-label="Video full screen" aria-describedby="browser-fullscreen-hint">
            <button class="btn" type="button" data-fullscreen-mode="in-app">In app</button>
            <button class="btn" type="button" data-fullscreen-mode="whole-screen">Whole screen</button>
          </div>
          <span id="browser-fullscreen-hint">In app fills the Browser tab. Whole screen fills your monitor. Press Esc to exit.</span>
        </div>
        <button class="browser-more-item" type="button" data-more-act="add-custom">
          <strong>Add custom URL to Favorites\u2026</strong>
          <span>Save any webpage or media link directly without visiting it first.</span>
        </button>
        <button class="browser-more-item" type="button" data-more-act="restore-defaults">
          <strong>Restore starter shortcuts</strong>
          <span>Bring back any removed starter sites (YouTube, SomaFM, Pluto TV, etc.) without removing your own.</span>
        </button>
        <button class="browser-more-item" type="button" data-more-act="open-library">
          <strong>Open Library \u2192 Favorites</strong>
          <span>View all Favorites across Radio, TV, Computer, and Web together.</span>
        </button>
        <button class="browser-more-item is-danger" type="button" data-act="clear-cookies">
          <strong>Clear browser cookies &amp; site data\u2026</strong>
          <span>Sign out of websites and clear cookies/storage in the Browser tab profile.</span>
        </button>
      </div>
      <div class="browser-save-feedback" data-role="more-feedback" role="status" aria-live="polite"></div>
    `;

    paintFullscreenButtons(el.panelBody, getState().settings.browserVideoFullscreen);
    const feedback = el.panelBody.querySelector('[data-role="more-feedback"]');
    el.panelBody.querySelector('[data-more-act="filters"]').addEventListener('click', () => {
      void openPanel('filters', { trigger: el.moreOpen });
    });

    el.panelBody.querySelector('[data-more-act="add-custom"]')?.addEventListener('click', () => {
      savePanelCustomMode = true;
      activePanel = 'save';
      renderSavePanel();
      el.panelBody.querySelector('input, select, button')?.focus?.();
    });

    el.panelBody.querySelector('[data-more-act="restore-defaults"]')?.addEventListener('click', async () => {
      try {
        bookmarks = await restoreDefaultBrowserBookmarks();
        renderBookmarks();
        feedback.textContent = 'Starter shortcuts restored.';
      } catch (err) {
        feedback.textContent = err?.message || 'Could not restore starter shortcuts.';
      }
    });

    el.panelBody.querySelector('[data-more-act="open-library"]')?.addEventListener('click', () => {
      closePanel();
      options.openFavorites?.('');
    });

    el.panelBody.querySelector('[data-act="clear-cookies"]')?.addEventListener('click', async () => {
      if (typeof globalThis.confirm === 'function'
          && !globalThis.confirm('Clear all browser cookies and sign out of websites in the Browser tab?')) {
        return;
      }
      try {
        await browserAction({ action: 'clear_cookies' });
        feedback.textContent = 'Browser cookies and logins cleared.';
      } catch (err) {
        feedback.textContent = err?.message || 'Could not clear cookies.';
      }
    });
  }

  function renderCollectPanel() {
    const data = collectedData || { page: {}, items: [] };
    const items = Array.isArray(data.items) ? data.items : [];
    const pageTitle = data.page?.title || getBrowserState().title || shortHost(data.page?.url || getBrowserState().url);
    el.panelTitle.textContent = 'Scan Page for Links';
    el.panelCard.classList.add('is-wide');

    if (!items.length) {
      el.panelBody.innerHTML = `
        <p class="browser-save-loading">No video, playlist, or channel links were detected on this page yet. Scroll the page so thumbnails load, or use <strong>\u2606 Favorite</strong> to save the current page.</p>
        <div class="browser-save-actions">
          <button class="btn" type="button" data-act="collect-retry">Scan again</button>
          <button class="btn btn-primary" type="button" data-act="switch-to-save">Save current page</button>
        </div>
      `;
      el.panelBody.querySelector('[data-act="collect-retry"]')?.addEventListener('click', () => {
        activePanel = '';
        void openPanel('collect');
      });
      el.panelBody.querySelector('[data-act="switch-to-save"]')?.addEventListener('click', () => {
        activePanel = '';
        void openPanel('save');
      });
      return;
    }

    const selected = new Set(items.slice(0, 12).map((item) => item.url));
    let filterText = '';
    let lastSavedGroupId = '';

    el.panelBody.innerHTML = `
      <div class="browser-collect-bar">
        <input class="browser-inline-input" type="search" data-role="collect-filter" placeholder="Filter ${items.length} links found on this page..." aria-label="Filter page links" />
        <button class="btn" type="button" data-act="collect-all">Select all</button>
        <button class="btn" type="button" data-act="collect-none">Clear</button>
        <span class="browser-collect-count" data-role="collect-count"></span>
      </div>
      <div class="browser-collect-grid" data-role="collect-grid"></div>
      <div class="browser-collect-dest">
        <div class="browser-field-row">
          <label class="browser-field">
            <span>Save into category</span>
            <select data-role="fav-group-select">${buildGroupOptions(NEW_GROUP_VALUE)}</select>
          </label>
          <label class="browser-field">
            <span>New category name</span>
            <input class="browser-inline-input" type="text" data-role="fav-group-new" value="${esc(cleanGroupName(pageTitle).slice(0, MAX_GROUP_NAME_LENGTH))}" placeholder="Category name..." maxlength="${MAX_GROUP_NAME_LENGTH}" />
          </label>
        </div>
        <div class="browser-collect-footer">
          <label class="browser-check-row">
            <input type="checkbox" data-role="collect-bookmarks" />
            <span>Also pin selected to top shortcuts bar</span>
          </label>
          <div class="browser-collect-btns">
            <button class="btn" type="button" data-act="open-favorites">Open in Library</button>
            <button class="btn btn-primary" type="button" data-act="collect-save">Save selected (${selected.size})</button>
          </div>
        </div>
        <div class="browser-save-feedback" data-role="collect-feedback" role="status" aria-live="polite"></div>
      </div>
    `;

    const filterInput = el.panelBody.querySelector('[data-role="collect-filter"]');
    const grid = el.panelBody.querySelector('[data-role="collect-grid"]');
    const countEl = el.panelBody.querySelector('[data-role="collect-count"]');
    const saveBtn = el.panelBody.querySelector('[data-act="collect-save"]');
    const feedback = el.panelBody.querySelector('[data-role="collect-feedback"]');
    const groupPicker = bindGroupSelector(el.panelBody, pageTitle);

    const visibleItems = () => {
      const q = filterText.trim().toLowerCase();
      if (!q) return items;
      return items.filter((item) => (
        String(item.title || '').toLowerCase().includes(q)
        || (item.channel && String(item.channel).toLowerCase().includes(q))
        || String(item.url || '').toLowerCase().includes(q)
      ));
    };

    const syncCounts = () => {
      countEl.textContent = `${selected.size} selected`;
      saveBtn.textContent = `Save selected (${selected.size})`;
      saveBtn.disabled = selected.size === 0;
    };

    const drawGrid = () => {
      panelArtAbort?.abort();
      const artController = typeof AbortController === 'function' ? new AbortController() : null;
      panelArtAbort = artController;
      const shown = visibleItems();
      grid.innerHTML = shown.map((item, idx) => {
        const checked = selected.has(item.url);
        const safeArt = safeBrowserArtworkUrl(item.artwork);
        const meta = [item.channel, item.duration].filter(Boolean).join(' \u00b7 ') || shortHost(item.url);
        return `
          <label class="browser-collect-item${checked ? ' is-selected' : ''}" data-item-url="${esc(item.url)}">
            <input type="checkbox" data-collect-check="${esc(item.url)}"${checked ? ' checked' : ''} />
            <div class="browser-collect-thumb" data-thumb-idx="${idx}">
              ${safeArt ? `<img data-relay-art="${esc(safeArt)}" alt="" hidden />` : ''}
              <span class="browser-collect-thumb-ph">${esc(shortHost(item.url).slice(0, 2).toUpperCase())}</span>
            </div>
            <div class="browser-collect-meta">
              <span class="browser-collect-title" title="${esc(item.title)}">${esc(item.title)}</span>
              <span class="browser-collect-sub">${esc(meta)}</span>
            </div>
          </label>
        `;
      }).join('');
      syncCounts();
      const signal = artController?.signal;
      for (const imgEl of grid.querySelectorAll('img[data-relay-art]')) {
        const rawArt = imgEl.getAttribute('data-relay-art');
        if (!rawArt) continue;
        const proxyItem = { id: `browser-link:${shortStableHash(rawArt)}`, source: 'browser', thumbnail: rawArt };
        void resolveArtworkRelay(proxyItem, { priority: 40, signal }).then(() => {
          if (disposed || signal?.aborted || !imgEl.isConnected) return;
          const relayUrl = isArtworkRelayUrl(proxyItem.thumbnail) ? proxyItem.thumbnail.trim() : '';
          if (!relayUrl) return;
          return loadArtworkImage(imgEl, relayUrl, { priority: 40, signal }).then(() => {
            if (disposed || signal?.aborted || !imgEl.isConnected) return;
            imgEl.hidden = false;
            const ph = imgEl.parentElement?.querySelector('.browser-collect-thumb-ph');
            if (ph) ph.hidden = true;
          });
        }).catch(() => {});
      }
    };

    grid.addEventListener('change', (event) => {
      const box = event.target.closest('[data-collect-check]');
      if (!box) return;
      const url = box.dataset.collectCheck;
      if (box.checked) selected.add(url);
      else selected.delete(url);
      box.closest('.browser-collect-item')?.classList.toggle('is-selected', box.checked);
      syncCounts();
    });

    filterInput.addEventListener('input', () => {
      filterText = filterInput.value;
      drawGrid();
    });

    el.panelBody.querySelector('[data-act="collect-all"]').addEventListener('click', () => {
      for (const item of visibleItems()) selected.add(item.url);
      drawGrid();
    });

    el.panelBody.querySelector('[data-act="collect-none"]').addEventListener('click', () => {
      for (const item of visibleItems()) selected.delete(item.url);
      drawGrid();
    });

    saveBtn.addEventListener('click', async () => {
      const chosen = items.filter((item) => selected.has(item.url));
      if (!chosen.length) return;
      const resolved = groupPicker.resolve();
      if (!resolved.ok) {
        feedback.textContent = resolved.error;
        return;
      }
      saveBtn.disabled = true;
      const alsoBm = Boolean(el.panelBody.querySelector('[data-role="collect-bookmarks"]')?.checked);
      let savedCount = 0;
      for (const entry of chosen) {
        if (disposed) break;
        const category = entry.kind === 'audio' ? 'Music' : 'Video';
        const fav = makeBrowserFavoriteItem({
          title: entry.title,
          url: entry.url,
          artwork: entry.artwork || '',
          category,
        });
        if (!fav) continue;
        addFavorite(fav);
        if (resolved.groupId) addFavoriteToGroup(fav.id, resolved.groupId);
        if (alsoBm) {
          try {
            const res = await saveBrowserBookmark({
              title: entry.title,
              url: entry.url,
              artwork: entry.artwork || '',
              category,
            });
            if (Array.isArray(res?.bookmarks)) bookmarks = res.bookmarks;
          } catch (_) {}
        }
        savedCount += 1;
      }
      if (disposed) return;
      if (alsoBm) renderBookmarks();
      dashboard.render();
      if (resolved.groupId) {
        groupPicker.refreshOptions(resolved.groupId);
        lastSavedGroupId = resolved.groupId;
      } else {
        lastSavedGroupId = '';
      }
      saveBtn.disabled = false;
      const listLabel = resolved.groupName ? ` into "${resolved.groupName}"` : '';
      feedback.textContent = `Saved ${savedCount} item${savedCount === 1 ? '' : 's'} to Favorites${listLabel}.`;
    });

    el.panelBody.querySelector('[data-act="open-favorites"]')?.addEventListener('click', () => {
      closePanel();
      options.openFavorites?.(lastSavedGroupId);
    });

    drawGrid();
  }

  async function openPanel(kind, { custom = false, trigger = null } = {}) {
    if (activePanel === kind && !custom) {
      closePanel();
      return;
    }
    const seq = ++panelSeq;
    panelTriggerEl = trigger || (kind === 'collect' ? el.collectOpen : (kind === 'more' ? el.moreOpen : el.saveOpen));
    activePanel = kind;
    savePanelCustomMode = kind === 'save' && Boolean(custom);
    if (el.panelOverlay.hidden) await hideForOverlay();
    if (disposed || seq !== panelSeq || activePanel !== kind) return;
    showPanel(true);
    el.panelCard.classList.toggle('is-wide', kind === 'collect' || kind === 'filters');
    if (kind === 'filters') {
      el.panelTitle.textContent = 'Shield Filters';
      el.panelBody.innerHTML = '<p class="browser-save-loading" role="status">Loading filters\u2026</p>';
      el.panelClose.focus();
      const current = () => !disposed && seq === panelSeq && activePanel === 'filters';
      try {
        // Follow a save across panel closes and tab remounts. A failed batch
        // refresh can still commit some lists, so read those back on failure.
        const data = await (pendingFilterChange?.catch(() => browserFilters()) ?? browserFilters());
        if (current()) renderShieldFilters(el.panelBody, data, current);
      } catch (error) {
        if (current()) el.panelBody.querySelector('[role="status"]').textContent = error.message;
      }
      return;
    }
    if (kind === 'more') {
      renderMorePanel();
      el.panelBody.querySelector('button')?.focus?.();
      return;
    }
    if (savePanelCustomMode) {
      inspectedPage = null;
      renderSavePanel();
      el.panelBody.querySelector('input, select, button')?.focus?.();
      return;
    }
    el.panelTitle.textContent = kind === 'collect' ? 'Scan Page for Links' : 'Save to Favorites';
    el.panelBody.innerHTML = `<p class="browser-save-loading">${kind === 'collect' ? 'Scanning page links and thumbnails...' : 'Reading page details...'}</p>`;
    try { el.panelClose.focus(); } catch (_) {}
    try {
      if (kind === 'collect') {
        const res = await browserAction({ action: 'collect' });
        collectedData = res?.collected || null;
        if (!disposed && seq === panelSeq && activePanel === 'collect') {
          renderCollectPanel();
          el.panelBody.querySelector('input, select, button')?.focus?.();
        }
      } else {
        const res = await browserAction({ action: 'inspect' });
        inspectedPage = res?.page || null;
        if (!disposed && seq === panelSeq && activePanel === 'save') {
          renderSavePanel();
          el.panelBody.querySelector('input, select, button')?.focus?.();
        }
      }
    } catch (_) {
      if (!disposed && seq === panelSeq && activePanel === kind) {
        if (kind === 'collect') { collectedData = null; renderCollectPanel(); }
        else { inspectedPage = null; renderSavePanel(); }
      }
    }
  }

  const dashboard = createBrowserDashboard(el.startScreen, {
    onNavigate: (url) => { void navigateTo(url); },
    onReturnToPage: () => {
      if (!getBrowserState().url) return;
      if (getState().currentItem) stopNativePlayer();
      preferHomeView = false;
      showingStart = false;
      syncUiFromState(getBrowserState());
      syncNativeBounds(true);
    },
    onOpenAddUrl: (trigger) => { void openPanel('save', { custom: true, trigger }); },
    onPinUrl: async (entry) => {
      const res = await saveBrowserBookmark(entry);
      if (!disposed && Array.isArray(res?.bookmarks)) {
        bookmarks = res.bookmarks;
        renderBookmarks();
      }
    },
    onUnpinBookmark: async (id) => {
      const list = await removeBrowserBookmark(id);
      if (!disposed) {
        bookmarks = list;
        renderBookmarks();
      }
    },
    onReorderBookmarks: async (nextList) => {
      await commitBookmarkOrder(nextList);
    },
    onRestoreDefaults: async () => {
      const list = await restoreDefaultBrowserBookmarks();
      if (!disposed) {
        bookmarks = list;
        renderBookmarks();
      }
    },
    onOpenLibraryFavorites: (groupId) => { options.openFavorites?.(groupId || ''); },
    getBookmarks: () => bookmarks,
    getBrowserState,
  });

  // Event wiring
  el.back.addEventListener('click', () => { void browserAction({ action: 'back' }).catch(() => {}); });
  el.forward.addEventListener('click', () => { void browserAction({ action: 'forward' }).catch(() => {}); });
  el.reload.addEventListener('click', () => {
    const action = getBrowserState().loading ? 'stop' : 'reload';
    void browserAction({ action }).catch(() => {});
  });
  function showHomeView() {
    if (disposed) return;
    closePanel({ restoreFocus: false });
    preferHomeView = true;
    showingStart = true;
    dashboard.render();
    syncUiFromState(getBrowserState());
    syncNativeBounds(true);
  }
  activeShowHome = showHomeView;

  el.home.addEventListener('click', showHomeView);

  el.addressForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void navigateTo(el.addressInput.value);
  });

  el.adblock.addEventListener('click', () => {
    const next = getBrowserState().adblock === false;
    void browserAction({ action: 'adblock', enabled: next }).catch(() => {});
  });
  el.adblock.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    void openPanel('filters', { trigger: el.adblock });
  });

  el.collectOpen.addEventListener('click', () => { void openPanel('collect'); });
  el.saveOpen.addEventListener('click', () => {
    const st = getBrowserState();
    void openPanel('save', { custom: showingStart || !st.url });
  });
  el.moreOpen.addEventListener('click', () => { void openPanel('more'); });
  el.panelClose.addEventListener('click', closePanel);
  let panelPressedInside = false;
  el.panelOverlay.addEventListener('pointerdown', (event) => { panelPressedInside = event.target !== el.panelOverlay; });
  el.panelOverlay.addEventListener('mousedown', (event) => { panelPressedInside = event.target !== el.panelOverlay; });
  el.panelOverlay.addEventListener('click', (event) => {
    const fromInside = panelPressedInside;
    panelPressedInside = false;
    if (event.target === el.panelOverlay && !fromInside) closePanel();
  });

  const onBookmarksBarClick = async (event) => {
    if (disposed) return;
    const pinBtn = event.target.closest('[data-act="pin-current"]');
    if (pinBtn) {
      const st = getBrowserState();
      if (showingStart || !st.url) {
        void openPanel('save', { custom: true, trigger: pinBtn });
        return;
      }
      const validUrl = canonicalWebUrl(st.url);
      if (!validUrl) return;
      try {
        const res = await saveBrowserBookmark({
          title: st.title || shortHost(validUrl),
          url: validUrl,
          artwork: st.artwork || st.favicon || '',
          category: 'Web',
        });
        if (!disposed && Array.isArray(res?.bookmarks)) {
          bookmarks = res.bookmarks;
          renderBookmarks();
          setStatus(`Pinned "${res.bookmark?.title || shortHost(validUrl)}" to top shortcuts bar.`);
        }
      } catch (err) {
        setStatus(err?.message || 'Could not pin page.', true);
      }
      return;
    }
    const openBtn = event.target.closest('[data-bm-url]');
    if (openBtn) {
      void navigateTo(openBtn.dataset.bmUrl);
      return;
    }
    const delBtn = event.target.closest('[data-bm-remove]');
    if (delBtn) {
      const id = delBtn.dataset.bmRemove;
      void removeBrowserBookmark(id).then((list) => {
        if (!disposed) {
          bookmarks = list;
          renderBookmarks();
        }
      }).catch(() => {});
    }
  };
  el.bookmarksBar.addEventListener('click', onBookmarksBarClick);

  let draggedPinId = '';
  const clearPinDropMarks = () => {
    for (const node of el.bookmarksBar.querySelectorAll('.browser-bm-chip.is-dragging, .browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after')) {
      node.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after');
    }
  };
  const onPinDragStart = (event) => {
    const chip = event.target.closest('.browser-bm-chip[data-bm-id]');
    if (!chip || event.target.closest('[data-bm-remove]')) {
      event.preventDefault();
      return;
    }
    draggedPinId = chip.dataset.bmId || '';
    chip.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', draggedPinId);
    }
  };
  const onPinDragOver = (event) => {
    if (!draggedPinId) return;
    const chip = event.target.closest('.browser-bm-chip[data-bm-id]');
    if (!chip || chip.dataset.bmId === draggedPinId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = chip.getBoundingClientRect();
    const after = (event.clientX - rect.left) > (rect.width / 2);
    for (const node of el.bookmarksBar.querySelectorAll('.browser-bm-chip.is-drop-before, .browser-bm-chip.is-drop-after')) {
      if (node !== chip) node.classList.remove('is-drop-before', 'is-drop-after');
    }
    chip.classList.toggle('is-drop-before', !after);
    chip.classList.toggle('is-drop-after', after);
  };
  const onPinDrop = (event) => {
    if (!draggedPinId) return;
    const chip = event.target.closest('.browser-bm-chip[data-bm-id]');
    const sourceId = draggedPinId;
    draggedPinId = '';
    const after = Boolean(chip?.classList.contains('is-drop-after'));
    clearPinDropMarks();
    if (!chip || chip.dataset.bmId === sourceId) return;
    event.preventDefault();
    const next = reorderBookmarkList(bookmarks, sourceId, chip.dataset.bmId, { after });
    if (next) void commitBookmarkOrder(next);
  };
  const onPinDragEnd = () => {
    draggedPinId = '';
    clearPinDropMarks();
  };
  const onPinKeyDown = (event) => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    const chip = event.target.closest('.browser-bm-chip[data-bm-id]');
    if (!chip) return;
    const id = chip.dataset.bmId;
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const moved = moveBookmarkByStep(bookmarks, id, delta);
    if (!moved) return;
    event.preventDefault();
    const item = moved.list[moved.index];
    setStatus(`Moved "${item.title}" to position ${moved.index + 1} of ${moved.list.length}.`);
    void commitBookmarkOrder(moved.list, { focusSelector: '.browser-bm-open', movedId: id });
  };
  el.bookmarksBar.addEventListener('dragstart', onPinDragStart);
  el.bookmarksBar.addEventListener('dragover', onPinDragOver);
  el.bookmarksBar.addEventListener('drop', onPinDrop);
  el.bookmarksBar.addEventListener('dragend', onPinDragEnd);
  el.bookmarksBar.addEventListener('keydown', onPinKeyDown);

  const onKeyDown = (event) => {
    if (disposed || !activePanel) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
    } else if (event.key === 'Tab' && !el.panelOverlay.hidden) {
      const items = [...el.panelCard.querySelectorAll('button, input, textarea, select, a[href]')]
        .filter(node => !node.disabled && !node.hidden && node.getClientRects().length);
      const first = items[0];
      const last = items.at(-1);
      if (!items.includes(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  };
  document.addEventListener('keydown', onKeyDown);

  const onResize = () => syncNativeBounds();
  window.addEventListener('resize', onResize);

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => syncNativeBounds());
    resizeObserver.observe(el.viewport);
  }

  // Watch only where overlays live, not the whole document: dialogs mount in
  // #modal-host, menus, toasts, notices and the drop hint are body children
  // (shown and hidden by their hidden attribute), the video picture is a class
  // on #app and the Picture panel is a popover (the toggle listener below).
  // A subtree observer on body fired on every clock tick and list render.
  let mutationObserver = null;
  if (typeof MutationObserver === 'function' && document.body) {
    const watchedOverlays = new WeakSet();
    const watchBodyOverlays = () => {
      for (const node of document.body.children || []) {
        if (watchedOverlays.has(node)) continue;
        if (!node.matches?.('.drop-hint, .persistence-notice, .favorite-undo-toast, .category-menu')) continue;
        watchedOverlays.add(node);
        mutationObserver.observe(node, { attributes: true, attributeFilter: ['hidden'] });
      }
    };
    mutationObserver = new MutationObserver(() => {
      watchBodyOverlays();
      checkAppOverlays();
    });
    mutationObserver.observe(document.body, { childList: true });
    const modalHost = document.getElementById('modal-host');
    if (modalHost) mutationObserver.observe(modalHost, { childList: true });
    const appRoot = document.getElementById('app');
    // The layout editor and its menus mount as direct children of #app.
    if (appRoot) mutationObserver.observe(appRoot, { childList: true, attributes: true, attributeFilter: ['class'] });
    watchBodyOverlays();
  }
  const onToggle = () => checkAppOverlays();
  document.addEventListener('toggle', onToggle, true);

  const unsubscribeFullscreen = bindFullscreenButtons(el.panelBody);
  const unsubscribeBrowser = subscribeBrowserState((next) => syncUiFromState(next));
  const unsubscribeFavorites = subscribe('favorites-change', () => {
    if (disposed) return;
    syncFavoriteButton();
    if (showingStart) dashboard.render();
  });
  const unsubscribeGroups = subscribe(FAVORITE_GROUPS_EVENT, () => {
    if (disposed) return;
    if (showingStart) dashboard.render();
  });
  const unsubscribeMode = subscribe('mode-change', (mode) => {
    if (mode !== 'browser') cleanup();
  });

  function cleanup() {
    if (disposed) return;
    disposed = true;
    panelSeq += 1;
    panelArtAbort?.abort();
    panelArtAbort = null;
    panelTriggerEl = null;
    activeCleanup = null;
    activeShowHome = null;
    dashboard.destroy();
    setBrowserTabOpen(false);
    unsubscribeFullscreen();
    unsubscribeBrowser();
    unsubscribeFavorites();
    unsubscribeGroups();
    unsubscribeMode();
    el.bookmarksBar.removeEventListener('click', onBookmarksBarClick);
    el.bookmarksBar.removeEventListener('dragstart', onPinDragStart);
    el.bookmarksBar.removeEventListener('dragover', onPinDragOver);
    el.bookmarksBar.removeEventListener('drop', onPinDrop);
    el.bookmarksBar.removeEventListener('dragend', onPinDragEnd);
    el.bookmarksBar.removeEventListener('keydown', onPinKeyDown);
    document.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('toggle', onToggle, true);
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    // Hide the native WebView2 control without closing/reloading so audio keeps playing.
    void browserAction({
      action: 'bounds',
      left: 0, top: 0, width: 0, height: 0, viewport_w: 0, viewport_h: 0, visible: false,
    }).catch(() => {});
  }
  activeCleanup = cleanup;

  setBrowserTabOpen(true);
  checkAppOverlays();
  void fetchBrowserBookmarks().then((list) => {
    if (!disposed) {
      bookmarks = list;
      renderBookmarks();
    }
  }).catch(() => {});

  void fetchBrowserState().then((st) => {
    if (disposed) return;
    if (options?.url) {
      preferHomeView = false;
      showingStart = false;
      syncUiFromState(st);
      void navigateTo(options.url);
    } else if (st.url && !preferHomeView) {
      showingStart = false;
      syncUiFromState(st);
      syncNativeBounds(true);
    } else {
      showingStart = true;
      dashboard.render();
      syncUiFromState(st);
      syncNativeBounds(true);
    }
  }).catch(() => {
    if (!disposed) {
      showingStart = true;
      dashboard.render();
      syncUiFromState(getBrowserState());
      syncNativeBounds(true);
    }
  });
}
