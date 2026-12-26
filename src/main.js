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
import { bindPlayerLocate, stationLocation } from './lib/player-locate.js';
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
import { isTabShown, selectTopTab, syncTopTabs } from './lib/top-tabs.js';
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
    const current = () => generation === modeGeneration && host.dataset.mode === modeId;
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
let visitingHiddenComputer = false;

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

async function locatePlaying(item) {
  if (item.source === 'computer') {
    if (getState().mode === 'computer' && document.querySelector('#view-host .computer-root')) emit('computer-locate-playing');
    else setMode('computer', { locate: item.id });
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
  if (getState().mode !== 'library') setMode('library');
  locateStation(location);
}

function setMode(mode, options) {
  if (!Object.hasOwn(MODES, mode)) mode = 'library';
  // An explicit file drop can open Computer for this visit even if its tab
  // is hidden. Leave the user's saved tab visibility alone.
  const tabs = document.querySelectorAll('.mode-btn');
  const settings = getState().settings;
  const temporary = mode === 'computer' && options?.droppedPlaylist && !isTabShown(mode, settings);
  if (!selectTopTab(mode, temporary ? {} : settings, tabs)) return;
  visitingHiddenComputer = Boolean(temporary);
  modeGeneration += 1;
  const releaseHandoff = holdVisualizerHandoff();
  setStateMode(mode);
  const host = document.getElementById('view-host');
  host.innerHTML = '';
  host.dataset.mode = mode;
  let pending;
  try {
    const modeOptions = mode === 'library'
      ? { showInComputer: (entry) => setMode('computer', { entry }) }
      : mode === 'browser'
        ? { ...(options || {}), openFavorites: (groupId = '') => { showFavorites(groupId); setMode('library'); } }
        : options;
    pending = MODES[mode](host, mode === 'now-playing' ? { ...modeOptions, locatePlaying } : modeOptions);
  } catch (err) {
    renderModeError(host, err);
  }
  if (pending && typeof pending.finally === 'function') pending.finally(releaseHandoff);
  else releaseHandoff();
  // Library search and Favorites share Computer's snapshot even with its tab hidden.
  if (mode !== 'computer') void computerLibrary.ensureComputerLibrary();
}

// A playlist file dropped anywhere on the window goes to Library > My
// Playlists, where the import result is shown. Dropped on the Tuner, new
// channels default to the band the dial is on.
function openDroppedPlaylist(files, skipped) {
  const items = droppedPlaylistItems(files, computerLibrary.getComputerLibrary());
  const droppedPlaylist = createComputerSessionPlaylist({ items });
  setMode('computer', { droppedPlaylist, skipped });
}

async function importDroppedPlaylist(file) {
  const type = getState().mode === 'tuner' ? tunerBand() : '';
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

function whenIdle(fn) {
  if (typeof globalThis.requestIdleCallback === 'function') {
    globalThis.requestIdleCallback(fn, { timeout: 5000 });
  } else {
    setTimeout(fn, 1500);
  }
}

function prefetchTabs() {
  const queue = PREFETCH_TABS.filter(([mode]) => (
    mode === 'settings' || !document.querySelector(`.mode-btn[data-mode="${mode}"]`)?.hidden
  ));
  const next = () => {
    const entry = queue.shift();
    if (!entry) return;
    Promise.resolve(entry[1]()).finally(() => whenIdle(next));
  };
  whenIdle(next);
}

function bindTopBar() {
  document.getElementById('modes-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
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
  const modeButtons = document.querySelectorAll('.mode-btn');
  const browserBtn = document.querySelector('.mode-btn[data-mode="browser"]');
  // Works before the Browser tab's code has loaded: the address waits in the options.
  setOpenBrowserHandler((url) => setMode('browser', { url }));
  subscribeBrowserState((browserState) => {
    browserBtn?.classList.toggle('has-browser-audio', browserState.playing_audio === true && browserState.muted !== true);
    const nextBrowserWake = browserState.playing_audio === true;
    if (nextBrowserWake !== browserAudibleForWake) {
      browserAudibleForWake = nextBrowserWake;
      syncPowerWake();
    }
  });
  syncPowerWake();
  const startMode = syncTopTabs(state.settings, modeButtons, state.settings.defaultMode);
  if (!unbindCatalogSettings) {
    unbindCatalogSettings = subscribe('settings-change', syncCatalogSourceSettings);
    subscribe('settings-change', syncTechnicalDetails);
    subscribe('settings-change', (settings) => {
      const { mode } = getState();
      const visible = syncTopTabs(settings, modeButtons, mode);
      if (visible !== mode && !visitingHiddenComputer) setMode(visible);
      if (visible === mode) visitingHiddenComputer = false;
    });
  }
  if (!unbindMediaPriority) {
    syncMediaPriority(false);
    unbindMediaPriority = subscribe('media-priority-change', syncMediaPriority);
  }
  // Both controls and Now Playing share the same destination resolver.
  playerLocate?.destroy();
  playerLocate = bindPlayerLocate({
    getCurrentItem, subscribe, library: computerLibrary, browserLeading: isBrowserLeadingBar,
    canLocate: () => isTabShown('computer', getState().settings),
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
