import {
  emit, initState, getState, isFavorite, normalizeLibraryCardSize, saveSettings, setMode as setStateMode, subscribe,
} from './lib/state.js';
import {
  getCachedUpdateCheck, hasAvailableUpdate, runStartupUpdateCheck, subscribeUpdateStatus,
} from './lib/update-status.js';
import { hasSavedProfile, maybeStartGuidedTour } from './lib/guided-tour.js';
import { catalogScheduler } from './lib/catalog-scheduler.js';
import { computerLibrary } from './lib/computer-library.js';
import { setArtworkPlaybackPriority } from './lib/artwork.js';
import { SOURCE_IDS } from './lib/sources.js';
import { initPlayer, getCurrentItem, getAudioSignal, getNowPlaying, isBrowserLeadingBar, isMediaAdvancing } from './lib/player.js';
import { refreshMpvStatus } from './lib/mpv-client.js';
import { bindPlayerBarFit } from './lib/player-bar-fit.js';
import { loadPlaylists, playlistsLoaded } from './lib/playlists.js';
import { bindPlayerLocate, computerDestination, stationDestination, stationLocation } from './lib/player-locate.js';
import { initPlayerMeter } from './lib/player-meter.js';
import { startSongLog } from './lib/song-log.js';
import { starredSongs } from './lib/starred-songs.js';
import { bindSongStar } from './lib/song-star.js';
import { favoriteNamesSnapshot, withFavoriteName } from './lib/favorite-names.js';
import './lib/favorite-rename.js'; // drops names of favorites no longer saved
import { initCaptureUi } from './lib/capture-ui.js';
import { initEqOverlay } from './lib/eq-overlay.js';
import { initSleepTimer } from './lib/sleep-timer.js';
import { initShutdownButton } from './lib/shutdown.js';
import {
  locateStation, renderLibrary, showFavorites, showMyPlaylists, importLocalPlaylist, dropStationPicture, pictureDropTarget,
} from './modes/library.js';
import { renderVisualizer } from './modes/visualizer.js';
import { holdVisualizerHandoff } from './lib/visualizer-slot.js';
import { setOpenBrowserHandler, subscribeBrowserState, syncBrowserFullscreenMode } from './lib/browser-client.js';
import { syncKeepMonitorAwake } from './lib/power-client.js';
import { controlMpvPlayback, isMpvPlaybackActive } from './lib/mpv-playback.js';
import { playClock } from './lib/play-clock.js';
import { clearPersistenceFailure, initPersistenceNotice, reportPersistenceFailure } from './lib/persistence-notice.js';
import { initFavoriteUndoToast } from './lib/favorite-undo.js';
import { initPlaylistDrop } from './lib/playlist-drop.js';
import { initializeStationImages } from './lib/station-images.js';
import { activeTopTabs, DEDICATED_TAB_DEFS, hasLocalMediaTab, isValidLayoutTab } from './lib/layout-config.js';
import { applyLayoutDocumentState, syncLayoutTopbar } from './lib/layout-topbar.js';
import { droppedPlaylistItems } from './lib/computer-dropped-files.js';
import { createComputerSessionPlaylist } from './lib/computer-session-playlists.js';
import { tunerBand } from './lib/tuner-band.js';

// Counts every tab change. A tab whose code loads on first open compares it
// after the load, so a tab the user already left never draws into the view.
let modeGeneration = 0;

function renderModeError(host, err) {
  console.error('Mode render failed:', err);
  host.innerHTML = `<div class="error-pane"><h2>Mode failed to load</h2><pre>${escape(err && err.stack || String(err))}</pre></div>`;
}

/**
 * A tab render function whose module is fetched on first use (a separate chunk
 * in the build). Once the module is in, it renders at once, as a plain import
 * would. While it loads, the call returns a promise that draws only if the
 * tab is still the one on screen; a load that fails shows the same error pane
 * as a render that throws, and is tried again the next time the tab opens.
 */
function lazyMode(modeId, loadModule, exportName) {
  let render = null;
  let loading = null;
  const load = () => {
    loading ||= loadModule().then((mod) => {
      if (typeof mod?.[exportName] !== 'function') throw new Error(`The ${modeId} tab has no ${exportName}.`);
      render = mod[exportName];
      return render;
    }).catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  };
  const draw = (host, options) => {
    if (render) return render(host, options);
    const generation = modeGeneration;
    const surfaceMode = options?.surfaceMode || modeId;
    const current = () => generation === modeGeneration && host.dataset.mode === surfaceMode;
    // The tab is never a dead blank while its code arrives.
    host.innerHTML = '<div class="empty-state" role="status"><p>Loading...</p></div>';
    return load()
      .then((ready) => {
        if (!current()) return;
        host.innerHTML = '';
        ready(host, options);
      })
      .catch((err) => {
        if (current()) renderModeError(host, err);
        else console.error(`The ${modeId} tab did not load:`, err);
      });
  };
  // Warm the chunk without drawing anything (see prefetchTabs).
  draw.prefetch = () => (render ? Promise.resolve(render) : load()).catch(() => null);
  return draw;
}

const renderTuner = lazyMode('tuner', () => import('./modes/tuner.js'), 'renderTuner');
const renderComputer = lazyMode('computer', () => import('./modes/computer.js'), 'renderComputer');
const renderAbout = lazyMode('about', () => import('./modes/about.js'), 'renderAbout');
const renderNowPlaying = lazyMode('now-playing', () => import('./modes/now-playing.js'), 'renderNowPlaying');
const renderBrowser = lazyMode('browser', () => import('./modes/browser.js'), 'renderBrowser');

const MODES = {
  library: renderLibrary,
  tuner: renderTuner,
  computer: renderComputer,
  'now-playing': renderNowPlaying,
  // A thin shell; the visualizer itself is a separate chunk loaded on first open.
  visualizer: renderVisualizer,
  browser: renderBrowser,
  about: renderAbout,
};

let unbindCatalogSettings = null;
let unbindMediaPriority = null;
let playerLocate;
let visitingHiddenSurface = false;
let layoutEditor;
let renderedPersonalStrip = true;

function showPersonalStrip() {
  return layoutEditor?.editing || getState().settings.uiLayout.chrome.showComputerPersonalStrip;
}

function showInComputer(entry) {
  setMode(computerDestination(getState().settings, entry), { entry });
}

function resolveModeRenderer(mode) {
  if (Object.hasOwn(MODES, mode)) return MODES[mode];
  const def = DEDICATED_TAB_DEFS[mode];
  if (def.target === 'computer-surface') {
    return (host, options) => {
      renderedPersonalStrip = showPersonalStrip();
      // The Computer facade forwards surface options to renderComputerSurface.
      // Use one lazy renderer so every local tab shares its synchronous fast path.
      return renderComputer(host, {
        ...options, surfaceMode: mode, lockedKind: def.kind, defaultView: def.defaultView,
        showPersonalStrip: renderedPersonalStrip,
      });
    };
  }
  return host => renderLibrary(host, { surfaceMode: mode, lockedSource: def.source, showInComputer });
}

function syncLayout(settings, mode) {
  const editing = layoutEditor?.editing === true;
  applyLayoutDocumentState(document.documentElement, settings, editing);
  const visible = syncLayoutTopbar(document.getElementById('modes-nav'), settings, mode, { editing });
  layoutEditor?.sync();
  return visible;
}

function refreshLayout() {
  const { settings, mode } = getState();
  const visible = syncLayout(settings, mode);
  if (visible === mode) visitingHiddenSurface = false;
  if (visible !== mode && !visitingHiddenSurface) setMode(visible);
  else if (DEDICATED_TAB_DEFS[mode]?.target === 'computer-surface' && renderedPersonalStrip !== showPersonalStrip()) {
    // Phase 3 omits the personal strip from these surfaces entirely when off.
    setMode(mode);
  }
}

function syncCatalogSourceSettings(settings) {
  for (const sourceId of SOURCE_IDS) {
    catalogScheduler.setSourceEnabled(
      sourceId, settings?.enabledSources?.[sourceId] !== false,
    );
  }
}

/** Simple vs. technical presentation is pure CSS keyed off this attribute. */
function syncTechnicalDetails(settings) {
  document.documentElement.dataset.techDetails = settings?.showTechnicalDetails === true ? 'on' : 'off';
  document.documentElement.dataset.libraryCardSize = normalizeLibraryCardSize(settings?.libraryCardSize);
}

function syncMediaPriority(active) {
  const enabled = active === true;
  catalogScheduler.setPlaybackPriority(enabled);
  setArtworkPlaybackPriority(enabled);
}

export async function locatePlaying(item) {
  if (item.source === 'computer') {
    const target = computerDestination(getState().settings, item);
    if (getState().mode === target && document.querySelector('#view-host .computer-root')) emit('computer-locate-playing');
    else if (target === 'computer') setMode('computer', { locate: item.id });
    else setMode(target, { locate: item.id });
    return;
  }
  if (!isFavorite(item.id) && !playlistsLoaded()) {
    const generation = modeGeneration;
    await loadPlaylists().catch(() => {});
    if (generation !== modeGeneration || getCurrentItem()?.id !== item.id) return;
  }
  if (isBrowserLeadingBar()) return;
  const location = stationLocation(item);
  if (!location) return;
  const target = stationDestination(getState().settings, location.item);
  if (getState().mode !== target) setMode(target);
  const lockedSource = DEDICATED_TAB_DEFS[target]?.source;
  locateStation(lockedSource ? { item: location.item, source: lockedSource } : location);
}

export function setMode(mode, options) {
  const settings = getState().settings;
  const tabs = activeTopTabs(settings);
  if (!isValidLayoutTab(mode)) mode = tabs[0];
  // Drops, favorites and locate commands may visit a hidden surface without
  // changing the saved tabs. A hidden button itself cannot navigate there.
  const temporary = mode === 'library' || (mode === 'browser' && options?.openBrowser)
    || (mode === 'computer' && (options?.droppedPlaylist || options?.locate || options?.entry));
  if (!tabs.includes(mode) && !temporary) return;
  visitingHiddenSurface = !tabs.includes(mode);
  modeGeneration += 1;
  const releaseHandoff = holdVisualizerHandoff();
  setStateMode(mode);
  syncLayout(settings, mode);
  const host = document.getElementById('view-host');
  host.innerHTML = '';
  host.dataset.mode = mode;
  host.dataset.surface = DEDICATED_TAB_DEFS[mode]?.target || mode;
  const local = mode === 'computer' || host.dataset.surface === 'computer-surface';
  // Favorites can request the snapshot synchronously while Library mounts.
  if (!local && modeGeneration === 1) deferComputerLibrary();
  let pending;
  try {
    const modeOptions = mode === 'library'
      ? { showInComputer }
      : mode === 'browser'
        ? { ...(options || {}), openFavorites: (groupId = '') => { showFavorites(groupId); setMode('library'); } }
        : options;
    pending = resolveModeRenderer(mode)(host, mode === 'now-playing'
      ? { ...modeOptions, locatePlaying, openLibrary: () => setMode('library') } : modeOptions);
  } catch (err) {
    renderModeError(host, err);
  }
  if (pending && typeof pending.finally === 'function') pending.finally(releaseHandoff);
  else releaseHandoff();
  // Local surfaces open their own session. On later departures they may
  // have cancelled an in-flight snapshot, so resume it immediately.
  if (!local && modeGeneration > 1) void computerLibrary.ensureComputerLibrary();
  return pending;
}

// Match media against the index even before the startup preload's idle turn.
export async function openDroppedPlaylist(files, skipped) {
  try {
    await computerLibrary.ensureComputerLibrary();
  } catch (error) {
    console.warn('Could not refresh the local index for dropped files:', error);
  }
  const items = droppedPlaylistItems(files, computerLibrary.getComputerLibrary());
  const droppedPlaylist = createComputerSessionPlaylist({ items });
  return setMode('computer', { droppedPlaylist, skipped });
}

export function droppedPlaylistType() {
  const { mode } = getState();
  if (mode === 'radio' || mode === 'tv') return mode;
  return mode === 'tuner' ? tunerBand() : '';
}

async function importDroppedPlaylist(file) {
  const type = droppedPlaylistType();
  showMyPlaylists();
  if (getState().mode !== 'library') setMode('library');
  await importLocalPlaylist(file, type);
}

function escape(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** The playing item under the name the user gave it, if it is a renamed
 *  favorite (the song log and starred songs name the station this way). */
function shownCurrentItem() {
  const item = getCurrentItem();
  return item && isFavorite(item.id) ? withFavoriteName(item, favoriteNamesSnapshot().names) : item;
}

// The header's dialogs load their code on the first click. One opens at a
// time: a second click while one loads, or while a dialog is already up, does
// nothing. The button shows that it is working, and a failed load says so
// (and can be retried) instead of failing silently.
let dialogOpening = false;

function openDialog(name, button, loadModule, open) {
  if (dialogOpening || document.querySelector('#modal-host .modal-backdrop')) return;
  dialogOpening = true;
  button?.classList.add('is-loading');
  button?.setAttribute('aria-busy', 'true');
  const noticeKey = `dialog-load:${name}`;
  loadModule()
    .then((mod) => {
      clearPersistenceFailure(noticeKey);
      return open(mod);
    })
    .catch((err) => {
      console.error(`${name} could not be opened:`, err);
      reportPersistenceFailure(noticeKey, `${name} could not be opened. Click its button to try again.`);
    })
    .finally(() => {
      dialogOpening = false;
      button?.classList.remove('is-loading');
      button?.removeAttribute('aria-busy');
    });
}

const loadSettingsModule = () => import('./lib/settings.js');

// After start-up, while the window is idle, fetch the other tabs' code (and
// Settings) one at a time so a first click draws at once. The Visualizer is
// left out: it is heavy and loads only when opened.
const PREFETCH_TABS = [
  ['tuner', renderTuner.prefetch],
  ['computer', renderComputer.prefetch],
  ['browser', renderBrowser.prefetch],
  ['now-playing', renderNowPlaying.prefetch],
  ['settings', () => loadSettingsModule().catch(() => null)],
  ['about', renderAbout.prefetch],
];

function whenIdle(fn, { timeout = 5000, fallback = 1500 } = {}) {
  if (typeof globalThis.requestIdleCallback === 'function') {
    const id = globalThis.requestIdleCallback(fn, { timeout });
    return () => globalThis.cancelIdleCallback?.(id);
  }
  const timer = setTimeout(fn, fallback);
  return () => clearTimeout(timer);
}

// Let the first non-local view paint. A search or a visit to Favorites
// needs the snapshot now, and a tab change takes over loading it altogether.
export function deferComputerLibrary() {
  let pending = true;
  const cancel = () => {
    pending = false;
    cancelIdle();
    offDemand();
    offMode();
  };
  const load = () => {
    if (!pending) return;
    cancel();
    void computerLibrary.ensureComputerLibrary();
  };
  const offDemand = subscribe('computer-library-needed', load);
  const offMode = subscribe('mode-change', cancel);
  const cancelIdle = whenIdle(load, { timeout: 1500, fallback: 250 });
}

export function prefetchTabs() {
  const { settings } = getState();
  const visible = activeTopTabs(settings);
  const queue = PREFETCH_TABS.filter(([mode]) => mode === 'settings'
    || (mode === 'computer' ? hasLocalMediaTab(settings) : visible.includes(mode)));
  const next = () => {
    const entry = queue.shift();
    if (!entry) return;
    Promise.resolve(entry[1]()).finally(() => whenIdle(next));
  };
  whenIdle(next);
}

async function openLayoutEditor(action) {
  try {
    if (!layoutEditor) {
      const { createLayoutEditor } = await import('./lib/layout-editor.js');
      layoutEditor ||= createLayoutEditor({
        getState, saveSettings, setMode,
        onEditingChange() {
          visitingHiddenSurface = false;
          refreshLayout();
        },
      });
    }
    clearPersistenceFailure('layout-editor');
    action(layoutEditor);
  } catch (error) {
    console.error('Layout editor could not be opened:', error);
    reportPersistenceFailure('layout-editor', 'Could not open the layout editor. Please try again.');
  }
}

function bindLayoutControls(nav) {
  nav.addEventListener('contextmenu', event => {
    event.preventDefault();
    void openLayoutEditor(editor => editor.openContextMenu(event));
  });
  subscribe('edit-layout', () => openLayoutEditor(editor => editor.setEditing(true)));
  subscribe('profile-cleared', () => layoutEditor?.setEditing(false));
  document.addEventListener('keydown', onLayoutKeydown);
}

export function onLayoutKeydown(event) {
  if (event.defaultPrevented || event.isComposing || event.repeat || document.fullscreenElement) return;
  const toggle = event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'l';
  const escape = event.key === 'Escape' && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey
    && (layoutEditor?.editing || layoutEditor?.panelOpen);
  if (!toggle && !escape) return;
  if (event.target.isContentEditable || event.target.closest?.('input, textarea, select, .computer-showcase-editor, [role="dialog"]')) return;
  // Browser keeps its dialog inside a hidden parent between visits.
  if (document.querySelector('.modal-backdrop, dialog[open], [aria-modal="true"]:not([hidden], [hidden] *, dialog:not([open]))')) return;
  if (!layoutEditor?.panelOpen && document.querySelector(
    '[role="menu"]:not([hidden], [hidden] *, [popover]), #np-options:not([hidden]), .np-wiki-editor:not([hidden]), '
    + '.computer-folders[data-floating="true"]:not([hidden])',
  )) return;
  try {
    if (document.querySelector(':popover-open') || document.querySelector('select:open')) return;
  } catch (_) { /* Older WebViews may lack these selectors. */ }
  event.preventDefault();
  if (escape) layoutEditor.handleEscape();
  else return openLayoutEditor(editor => editor.setEditing(!editor.editing));
}

function bindTopBar() {
  const nav = document.getElementById('modes-nav');
  bindLayoutControls(nav);
  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn || btn.hidden) return;
    setMode(btn.dataset.mode);
  });
  const settingsBtn = document.getElementById('settings-btn');
  settingsBtn.addEventListener('click', () => {
    openDialog('Settings', settingsBtn, loadSettingsModule, ({ openSettings }) => openSettings());
  });
  const updateBtn = document.getElementById('update-available-btn');
  updateBtn?.addEventListener('click', () => {
    openDialog('Settings', updateBtn, loadSettingsModule, ({ openSettings }) => openSettings({ focusUpdates: true }));
  });
  function syncUpdateIndicator(entry) {
    const available = hasAvailableUpdate(entry);
    settingsBtn.classList.toggle('has-update', available);
    if (!updateBtn) return;
    updateBtn.hidden = !available;
    if (available) {
      const latest = entry.result.latest_version;
      updateBtn.querySelector('.topbar-update-label').textContent = `Update v${latest}`;
      updateBtn.title = `Update available: v${latest} \u2014 open Settings to install`;
      updateBtn.setAttribute('aria-label', updateBtn.title);
    }
  }
  subscribeUpdateStatus(syncUpdateIndicator);
  syncUpdateIndicator(getCachedUpdateCheck());
  const scheduleUpdateCheck = () => whenIdle(() => {
    void runStartupUpdateCheck({ isEnabled: () => getState().settings?.checkUpdatesOnStartup === true });
  });
  scheduleUpdateCheck();
  subscribe('settings-change', (settings, changed) => {
    if (settings.checkUpdatesOnStartup && changed?.includes('checkUpdatesOnStartup')) scheduleUpdateCheck();
  });
  document.getElementById('song-log-btn')?.addEventListener('click', (event) => { openDialog('The song log', event.currentTarget, () => import('./lib/song-log-panel.js'), ({ openSongLog }) => openSongLog()); });
}

async function boot() {
  initPersistenceNotice();
  initFavoriteUndoToast();
  const hadSavedProfile = hasSavedProfile();
  await initState();
  void syncBrowserFullscreenMode(getState().settings.browserVideoFullscreen);
  // A port change can restore an existing profile during initState().
  const restoredProfile = !hadSavedProfile && hasSavedProfile();
  subscribe('settings-change', (settings, changed) => {
    if (!changed || changed.includes('browserVideoFullscreen')) {
      void syncBrowserFullscreenMode(settings.browserVideoFullscreen);
    }
    if ((!changed || changed.includes('keepMonitorAwake')) && isMpvPlaybackActive()) {
      void controlMpvPlayback({ action: 'keep_awake', enabled: settings.keepMonitorAwake !== false });
    }
    syncPowerWake();
  });
  let browserAudibleForWake = false;
  function syncPowerWake() {
    const cur = getState();
    const allow = cur.settings?.keepMonitorAwake !== false;
    const active = cur.isPlaying === true || browserAudibleForWake;
    void syncKeepMonitorAwake(allow && active);
  }
  subscribe('playing-change', syncPowerWake);
  // Surprise me starts off on each launch so opening Now Playing never looks active before the user turns it on.
  if (getState().settings.nowPlayingSurprise) saveSettings({ nowPlayingSurprise: false });
  initializeStationImages().catch(() => {});
  initPlayer();
  refreshMpvStatus().catch(() => {});
  bindPlayerBarFit(document.getElementById('player-bar'));
  // How long the loaded item has played, for the Now Playing tab (two
  // numbers kept on the player's events; nothing runs on its own).
  playClock.start(subscribe, getCurrentItem, isMediaAdvancing);
  // The LED sound meter after EQ; Settings > Appearance switches it.
  initPlayerMeter({
    signal: getAudioSignal(),
    getSettings: () => getState().settings,
    subscribeSettings: (fn) => subscribe('settings-change', fn),
    // Clicking the player bar's meter goes to the next look.
    saveSettings,
  });
  // The song log names the station from the item that is playing.
  startSongLog(subscribe, (itemId) => {
    const item = shownCurrentItem();
    return item?.id === itemId ? item : null;
  });
  // Starred songs (their list is in the Song log panel) and the player bar's
  // star for the song playing now.
  starredSongs.start();
  bindSongStar({
    button: document.getElementById('player-song-star'),
    starred: starredSongs,
    getNowPlaying,
    getCurrentItem: shownCurrentItem,
    subscribe,
  });
  initCaptureUi();
  initEqOverlay();
  initSleepTimer();
  bindTopBar();
  // Route external files after the more specific in-page drop handlers.
  initPlaylistDrop({
    onMedia: openDroppedPlaylist,
    onPlaylist: importDroppedPlaylist, onPicture: dropStationPicture, getPictureTarget: pictureDropTarget,
  });
  const state = getState();
  syncCatalogSourceSettings(state.settings);
  syncTechnicalDetails(state.settings);
  const browserBtn = document.querySelector('.mode-btn[data-mode="browser"]');
  // Works before the Browser tab's code has loaded: the address waits in the options.
  setOpenBrowserHandler((url) => setMode('browser', { url, openBrowser: true }));
  subscribeBrowserState((browserState) => {
    browserBtn?.classList.toggle('has-browser-audio', browserState.playing_audio === true && browserState.muted !== true);
    const nextBrowserWake = browserState.playing_audio === true;
    if (nextBrowserWake !== browserAudibleForWake) {
      browserAudibleForWake = nextBrowserWake;
      syncPowerWake();
    }
  });
  syncPowerWake();
  const startMode = syncLayout(state.settings, state.settings.defaultMode);
  if (!unbindCatalogSettings) {
    unbindCatalogSettings = subscribe('settings-change', syncCatalogSourceSettings);
    subscribe('settings-change', syncTechnicalDetails);
    subscribe('settings-change', refreshLayout);
  }
  if (!unbindMediaPriority) {
    syncMediaPriority(false);
    unbindMediaPriority = subscribe('media-priority-change', syncMediaPriority);
  }
  // Both controls and Now Playing share the same destination resolver.
  playerLocate?.destroy();
  playerLocate = bindPlayerLocate({
    getCurrentItem, subscribe, library: computerLibrary, browserLeading: isBrowserLeadingBar,
    onLocate: locatePlaying,
  });
  setMode(startMode);
  maybeStartGuidedTour(hadSavedProfile || restoredProfile, state.settings);
  prefetchTabs();
}

window.addEventListener('DOMContentLoaded', () => {
  // The shutdown control must work even while persisted state or a source is
  // still starting. initShutdownButton is idempotent for tests/hot reloads.
  initShutdownButton();
  boot().catch((err) => {
    console.error('Boot failed:', err);
    const host = document.getElementById('view-host');
    if (host) {
      host.innerHTML = `<div class="error-pane"><h2>Failed to start</h2><pre>${escape(err && err.stack || String(err))}</pre></div>`;
    }
  });
});
