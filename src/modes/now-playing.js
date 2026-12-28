/**
 * Now Playing tab: whatever plays now, shown large. The station or item
 * picture (with the same initials tile as the cards), its name and category,
 * the song the station announces with the star and Copy, the stream details
 * the app already knows, and a large copy of the player bar's LED sound meter,
 * over a blurred and dimmed copy of the picture.
 *
 * It only reads what other parts of the app keep: the player (the item, the
 * song, the stream it plays), the favorites, the station pictures, the play
 * clock and the shared sound signal. While idle it can replay recent media
 * and lazily display its thumbnails. It never touches Web Audio.
 *
 * Costs nothing while closed: leaving the tab removes every listener, timer,
 * picture load and the meter's subscription (mountNowPlaying's destroy). While
 * open, it changes only on events; one timer moves the "Playing for" line on
 * once a minute while something plays and the window is shown.
 */

import {
  addFavorite as appAddFavorite, getState, isFavorite as appIsFavorite, removeFavorite as appRemoveFavorite,
  saveSettings, subscribe as appSubscribe,
} from '../lib/state.js';
import {
  BROWSER_BAR_CHANGE, COMPUTER_CONVERTED_CHANGE, COMPUTER_LEVELLING_CHANGE, PLAYER_SILENT_CHANGE, getAudioSignal,
  getComputerLevellingDetails, getCurrentItem as appCurrentItem, getNowPlaying as appNowPlaying, getCurrentPart,
  isBrowserLeadingBar as appIsBrowserLeadingBar, getCurrentPlaybackPosition, isComputerPlaybackConverted,
  isMediaAdvancing, isPlayerSilent, seekToPosition, beginSeekScrub, endSeekScrub, playItem,
} from '../lib/player.js';
import { onRecentPlaysChange } from '../lib/recent-plays.js';
import { COMPUTER_LOCK_EVENT } from '../lib/computer-lock.js';
import { MPV_SCRUB_CHANGE, subscribeMpvPlayback } from '../lib/mpv-playback.js';
import {
  addBookBookmark, listBookBookmarks, onBookBookmarksChange, removeBookBookmark,
} from '../lib/book-bookmarks.js';
import {
  getComputerLibrary as appGetComputerLibrary, subscribeComputerLibrary as appSubscribeComputerLibrary,
} from '../lib/computer-library.js';
import {
  onComputerShuffleChange, readBookResumeByKey, playComputerEntries, reportMissingComputerFile,
  reportOfflineComputerFolder,
} from '../lib/computer-play.js';
import { isComputerItem } from '../lib/item-model.js';
import { NOW_PLAYING_EVENT } from '../lib/now-playing.js';
import { bindSongStar as appBindSongStar } from '../lib/song-star.js';
import { starredSongs } from '../lib/starred-songs.js';
import { favoriteNamesSnapshot } from '../lib/favorite-names.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupsSnapshot } from '../lib/favorite-groups.js';
import { loadPlaylistBadgeNames } from '../lib/playlists.js';
import { onPlayedStreamChange } from '../lib/played-streams.js';
import {
  loadArtworkImage, playlistCoverSourceFor, resolveArtworkRelay, stationImageSourceFor,
} from '../lib/artwork.js';
import { loadStationImages, onStationImagesChange as appOnStationImagesChange } from '../lib/station-images.js';
import { createPlayerMeter } from '../lib/player-meter.js';
import { createPlayerWaveform } from '../lib/player-waveform.js';
import { MEDIA_ADVANCING_EVENT, playClock as appPlayClock } from '../lib/play-clock.js';
import { fetchRadioSongArtwork } from '../lib/song-artwork.js';
import { fetchWikipediaSummary } from '../lib/wikipedia.js';
import {
  getWikipediaOverride, onWikipediaOverridesChange, removeWikipediaOverride, setWikipediaOverride,
} from '../lib/wikipedia-overrides.js';
import {
  fetchBrowserState as appFetchBrowserState, getBrowserState as appGetBrowserState, isBrowserPlayingAudio,
  subscribeBrowserState as appSubscribeBrowserState,
} from '../lib/browser-client.js';
import { createBestStreamStatus } from './library/other-streams.js';
import { enabledSurpriseSources, mountSurprise } from './now-playing-surprise.js';
import { createNowPlayingOptions } from './now-playing-options.js';
import { attachVisualizerBackdrop } from './visualizer-backdrop.js';
import { nowPlayingVisualizerWanted, prefersReducedMotion } from '../lib/now-playing-background.js';
import { NOW_PLAYING_MODE, browserNowPlayingItem } from './now-playing/format.js';
import { mountRecentPlaysPanel } from './now-playing/recent.js';
import { createBookController } from './now-playing/book.js';
import { createWideWaveformController } from './now-playing/wide-waveform.js';
import { createWikiController } from './now-playing/wiki.js';
import { createMeterStylizerController } from './now-playing/meter-stylizer.js';
import { createArtworkController } from './now-playing/artwork.js';
import { createTrackInfoController } from './now-playing/track-info.js';

// The meter customizer's styles (src/styles/meter-stylizer.css) load with this
// module. A dynamic import, so the bundler makes a stylesheet of it while a
// plain Node test, which cannot load a .css file, just skips it.
import('../styles/meter-stylizer.css').catch(() => {});
// The options popover's styles, the same way (now-playing.css itself has no
// transitions; the popover's own sheet is kept apart).
import('../styles/now-playing-options.css').catch(() => {});

export {
  NOW_PLAYING_MODE, NOW_PLAYING_METER_SEGMENTS, NOW_PLAYING_ART_PRIORITY, NOW_PLAYING_TEXT, NOW_PLAYING_WIKI_TEXT,
  NOW_PLAYING_METER_TEXT, NOW_PLAYING_ART_TEXT, kindText, songApplies, countryText, languageText, elapsedText,
  msToNextMinute, playingForText, songView, announceable, detailRows, shownItem, nowPlayingView,
} from './now-playing/format.js';

function defaultDeps() {
  return {
    doc: globalThis.document,
    win: globalThis.window,
    subscribe: appSubscribe,
    getCurrentItem: appCurrentItem,
    playItem, playComputerEntries, reportMissingComputerFile, reportOfflineComputerFolder,
    getPlaybackPosition: getCurrentPlaybackPosition,
    getPlaybackSession: null,
    seekToPosition,
    beginSeekScrub,
    endSeekScrub,
    listBookBookmarks,
    addBookBookmark,
    removeBookBookmark,
    onBookBookmarksChange,
    readBookResumeByKey,
    getBrowserState: appGetBrowserState,
    isBrowserLeadingBar: appIsBrowserLeadingBar,
    fetchBrowserState: appFetchBrowserState,
    subscribeBrowserState: appSubscribeBrowserState,
    getCurrentPart,
    getComputerLevellingDetails,
    isComputerPlaybackConverted,
    getNowPlaying: appNowPlaying,
    isPlaying: () => getState().isPlaying === true,
    isAdvancing: isMediaAdvancing,
    isSilent: isPlayerSilent,
    getSettings: () => getState().settings,
    getMode: () => getState().mode,
    saveSettings,
    isFavorite: appIsFavorite,
    getFavorites: () => getState().favorites || [],
    addFavorite: appAddFavorite,
    removeFavorite: appRemoveFavorite,
    favoriteNames: () => favoriteNamesSnapshot().names,
    favoriteGroups: favoriteGroupsSnapshot,
    signal: getAudioSignal(),
    starred: starredSongs,
    bindSongStar: appBindSongStar,
    createMeter: createPlayerMeter,
    createWaveform: createPlayerWaveform,
    playClock: appPlayClock,
    clipboard: globalThis.navigator?.clipboard,
    loadImage: loadArtworkImage,
    resolveArtwork: resolveArtworkRelay,
    customSourceFor: stationImageSourceFor,
    loadStationImages,
    playlistCoverSourceFor,
    onStationImagesChange: appOnStationImagesChange,
    getComputerLibrary: appGetComputerLibrary,
    subscribeComputerLibrary: appSubscribeComputerLibrary,
    playedStream: () => getState().currentStream,
    bestStream: (item, options) => createBestStreamStatus(item, options),
    fetchSongArtwork: globalThis.window?.WORLDMEDIA_PROXY ? fetchRadioSongArtwork : null,
    fetchWikipedia: globalThis.window?.WORLDMEDIA_PROXY ? fetchWikipediaSummary : null,
    getWikipediaOverride,
    setWikipediaOverride,
    removeWikipediaOverride,
    onWikipediaOverridesChange,
    // The same as pressing the tab's button in the top bar. If the tab was
    // hidden in Settings (for example Visualizer), re-enable it so the jump works.
    openMode: (mode) => {
      const settings = getState().settings;
      if (settings?.tabsShown?.[mode] === false) {
        saveSettings({ tabsShown: { ...(settings.tabsShown || {}), [mode]: true } });
      }
      globalThis.document?.querySelector?.(`.mode-btn[data-mode="${mode}"]`)?.click?.();
    },
    // The Visualizer behind the tab (modes/visualizer-backdrop.js), on the
    // app's own state; replaced in tests.
    attachBackdrop: (root, options) => attachVisualizerBackdrop(root, options),
    isBrowserPlaying: isBrowserPlayingAudio,
    reducedMotion: null,
    visualizerLoad: undefined,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  };
}

/**
 * Build the tab into `host`. Every dependency can be replaced (tests).
 * Returns { root, refresh, destroy, ... }; destroy leaves nothing behind.
 */
export function mountNowPlaying(host, options = {}) {
  const deps = { ...defaultDeps(), ...options };
  const { doc } = deps;
  const stops = [];
  let destroyed = false;

  function make(tag, className = '', attrs = null, text = null) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (attrs) for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    return node;
  }
  function append(parent, ...children) {
    for (const child of children) if (child) parent.appendChild(child);
    return parent;
  }
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  function listen(node, type, fn, opts) {
    node.addEventListener(type, fn, opts);
    stops.push(() => node.removeEventListener(type, fn, opts));
  }

  /* -- State kept between renders -- */
  let current = null; // the player's item shown now
  const activeItem = () => deps.getCurrentItem()
    || browserNowPlayingItem(deps.getBrowserState?.(), Boolean(deps.isBrowserLeadingBar?.()));
  const favorite = (item) => Boolean(item && deps.isFavorite(item.id));

  function hidden() {
    return doc?.visibilityState === 'hidden';
  }

  const reducedMotion = () => (typeof deps.reducedMotion === 'function'
    ? deps.reducedMotion() === true
    : prefersReducedMotion(deps.win));
  // Panels share the DOM helpers and teardown stack. Read live values even
  // from callbacks that run after the track changes or the tab closes.
  const ctx = {
    deps, doc, make, append, listen, setText, stops, reducedMotion, hidden, favorite, activeItem,
    get current() { return current; },
    get destroyed() { return destroyed; },
  };

  /* -- The shell -- */
  // Layers, back to front: the ambient tint (cover modes, no picture), the
  // blurred cover, the Visualizer (added only while it is wanted), the scrim,
  // the scrolling content, the Surprise bar docked at the bottom, and the
  // options button with its popover.
  const root = make('div', 'np-root');
  const { empty, libraryBtn, tunerBtn, syncRecent, syncTabLinks } = mountRecentPlaysPanel(ctx, render);
  const layout = make('div', 'np-layout');
  const info = make('div', 'np-info');
  const track = createTrackInfoController(ctx, render);
  const { infoHead, part, song, details } = track.parts;
  const waveform = createWideWaveformController(ctx, { part, currentBookmarks: () => book.currentBookmarks() });
  const { syncWideWaveform } = waveform;
  const book = createBookController(ctx, waveform.syncWideBookmarks);
  const stylizer = createMeterStylizerController(ctx);
  const { syncMeter, syncMeterLook } = stylizer;
  const surpriseToggle = make('input', 'switch', { type: 'checkbox', role: 'switch', 'aria-controls': 'np-surprise-area' });
  const surpriseArea = make('div', 'np-surprise-area', { id: 'np-surprise-area', role: 'group', 'aria-label': 'Surprise me controls' });
  const surpriseBar = append(make('div', 'np-surprise'),
    append(make('label', 'np-surprise-toggle'), surpriseToggle, make('span', '', null, 'Surprise me')),
    surpriseArea);
  let surprise = null;
  function syncSurprise() {
    const settings = deps.getSettings();
    const hasSources = enabledSurpriseSources(settings).length > 0;
    const shown = hasSources && settings.nowPlayingShowSurprise === true;
    const expanded = shown && settings.nowPlayingSurprise === true;
    surpriseBar.hidden = !shown;
    surpriseBar.classList.toggle('is-active', expanded);
    surpriseToggle.checked = expanded;
    surpriseArea.hidden = !expanded;
    surpriseToggle.setAttribute('aria-expanded', String(expanded));
    if (shown) {
      if (surprise) surprise.syncSettings();
      else surprise = mountSurprise(surpriseArea, deps);
    } else {
      surprise?.destroy();
      surprise = null;
      if (settings.nowPlayingSurprise === true && settings.nowPlayingShowSurprise !== true) {
        deps.saveSettings({ nowPlayingSurprise: false });
      }
    }
  }
  listen(surpriseToggle, 'change', () => {
    const on = surpriseToggle.checked;
    deps.saveSettings({ nowPlayingSurprise: on });
    syncSurprise();
    if (on) surprise?.start?.();
  });
  stops.push(() => surprise?.destroy());

  let wikiPanel;
  const npOptions = createNowPlayingOptions({
    doc,
    getSettings: deps.getSettings,
    saveSettings: deps.saveSettings,
    previewSlider: key => artwork.previewSlider(key),
    openMode: deps.openMode,
    reducedMotion,
    visualizerPlaying: () => nowPlayingVisualizerWanted({
      settings: deps.getSettings(), isPlaying: deps.isPlaying(), currentItem: deps.getCurrentItem(),
    }, { browserPlaying: deps.isBrowserPlaying?.() === true, reducedMotion: reducedMotion() }),
    // "Change Wikipedia article..." in the panel, for when no article was
    // found automatically (so the card itself is not there to use).
    canChangeWikipedia: () => wikiPanel?.canChangeWiki() ?? false,
    changeWikipedia: options => wikiPanel?.openWikiEditor(options),
  });
  stops.push(() => npOptions.destroy());

  const artwork = createArtworkController(ctx, { root, layout, infoHead, details, npOptions });
  const { art, tint, backdrop, scrim } = artwork.parts;
  wikiPanel = createWikiController(ctx);
  const { syncWiki } = wikiPanel;
  append(info, infoHead, song, book.bookmarkSection, stylizer.parts.meterBox, details, wikiPanel.parts.wiki);
  append(layout, art, info);
  const { wideWaveformBar } = waveform.parts;
  const scroller = make('div', 'np-scroll');
  append(scroller, empty, layout);
  append(root, tint, backdrop, scrim, scroller, wideWaveformBar, surpriseBar, npOptions.button, npOptions.panel);
  host.appendChild(root);

  function render() {
    if (destroyed) return;
    const item = activeItem();
    const v = track.view();
    current = item || null;
    waveform.setPart(v.part || '');
    book.syncBook(item);
    track.syncShuffleBadge();
    const focusWasInEmpty = !v.empty && !empty.hidden && empty.contains?.(doc.activeElement);
    root.dataset.state = v.empty ? 'empty' : 'playing';
    empty.hidden = !v.empty;
    layout.hidden = v.empty;
    syncRecent();
    syncMeter();
    if (v.empty) {
      track.clearSong();
      root.classList.remove('is-mpv-video');
      artwork.syncPicture(null);
      track.syncBest(null);
      syncWiki(null);
      track.clearFacts();
      artwork.syncBackdropLayers();
      syncWideWaveform();
      if (npOptions.isOpen) npOptions.sync();
      return;
    }
    track.renderHeading(item, v, focusWasInEmpty);
    artwork.syncArtFrame(v);
    track.renderDetails(item, v);
    artwork.renderPicture(item, v.logo);
    track.syncBest(item);
    syncWiki(item);
    track.syncTick();
    syncWideWaveform();
    if (npOptions.isOpen) npOptions.sync();
  }

  track.mount();
  const meter = stylizer.mount();

  /* -- Events -- */
  const on = (event, fn) => {
    const stop = deps.subscribe(event, fn);
    if (typeof stop === 'function') stops.push(stop);
  };
  function refreshStation() {
    loadPlaylistBadgeNames(deps.getFavorites(), activeItem());
    render();
  }
  stops.push(onComputerShuffleChange(track.syncShuffleBadge));
  on('current-item', refreshStation);
  stops.push(subscribeMpvPlayback(() => { if (!destroyed) render(); }));
  stops.push(appSubscribe(MPV_SCRUB_CHANGE, syncWideWaveform));
  on('playing-change', () => {
    artwork.onPlayingChange();
    render();
  });
  on(PLAYER_SILENT_CHANGE, () => {
    artwork.onSilentChange();
    syncMeter();
  });
  on('loudness-change', (enabled) => {
    stylizer.setLoudness(enabled);
    syncMeter();
  });
  on(COMPUTER_CONVERTED_CHANGE, render);
  on(COMPUTER_LEVELLING_CHANGE, track.refreshFacts);
  // The clock starts and stops with this (play-clock.js), and the timer too.
  on(MEDIA_ADVANCING_EVENT, render);
  on(NOW_PLAYING_EVENT, render);
  on('playlists-change', () => {
    artwork.syncArtLocate();
    if (current?.source === 'playlist') track.refreshFacts();
  });
  on('favorites-change', refreshStation);
  on(FAVORITE_GROUPS_EVENT, render);
  // The stream that plays is known once the relay has connected.
  on('media-relay', render);
  stops.push(onPlayedStreamChange((id) => {
    if (current && (!id || id === current.id)) track.refreshFacts();
  }));
  on(BROWSER_BAR_CHANGE, () => render());
  stops.push(onRecentPlaysChange(syncRecent));
  on(COMPUTER_LOCK_EVENT, syncRecent);
  on('settings-change', () => {
    syncRecent();
    artwork.syncPicture(activeItem());
    artwork.syncArtLocate();
    artwork.syncBackdrop();
    void artwork.syncArtFx();
    stylizer.setLoudness(null);
    syncSurprise();
    syncTabLinks();
    syncMeterLook();
    syncMeter();
    track.syncBest(current);
    syncWiki(current);
    waveform.refreshTheme();
    syncWideWaveform();
    if (isComputerItem(current)) track.refreshFacts();
  });
  const stopPictures = deps.onStationImagesChange?.(() => {
    if (destroyed) return;
    artwork.syncPicture(activeItem());
    if (!empty.hidden) syncRecent();
  });
  if (typeof stopPictures === 'function') stops.push(stopPictures);
  if (typeof deps.subscribeBrowserState === 'function') {
    const stopBrowser = deps.subscribeBrowserState((next, prev) => {
      if (destroyed) return;
      if (
        next.playing_audio !== prev?.playing_audio
        || next.muted !== prev?.muted
        || next.url !== prev?.url
        || next.title !== prev?.title
        || next.media_title !== prev?.media_title
        || next.artist !== prev?.artist
        || next.artwork !== prev?.artwork
        || next.favicon !== prev?.favicon
        || next.eq_status !== prev?.eq_status
        || next.eq_reason !== prev?.eq_reason
      ) {
        render();
      }
    });
    if (typeof stopBrowser === 'function') stops.push(stopBrowser);
  }
  if (doc?.addEventListener) {
    const onVisibility = () => { if (!destroyed) render(); };
    doc.addEventListener('visibilitychange', onVisibility);
    stops.push(() => doc.removeEventListener('visibilitychange', onVisibility));
  }

  syncSurprise();
  syncTabLinks();
  artwork.syncBackdrop();
  syncMeterLook();
  refreshStation();
  if (deps.getBrowserState?.()?.ready === true && typeof deps.fetchBrowserState === 'function') {
    void deps.fetchBrowserState().catch(() => {});
  }

  artwork.mountBackdrop();
  // The system's reduced-motion choice can change while the tab is open.
  let motionQuery = null;
  try { motionQuery = deps.win?.matchMedia?.('(prefers-reduced-motion: reduce)') || null; } catch (_) { motionQuery = null; }
  if (typeof motionQuery?.addEventListener === 'function') {
    const onMotion = () => {
      if (destroyed) return;
      wikiPanel.onMotion();
      artwork.onMotion();
      npOptions.sync();
    };
    motionQuery.addEventListener('change', onMotion);
    stops.push(() => motionQuery.removeEventListener('change', onMotion));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    track.destroy();
    artwork.destroy();
    wikiPanel.destroy();
    for (const stop of stops.splice(0).reverse()) {
      try { stop(); } catch (_) { /* the rest still runs */ }
    }
    root.remove?.();
  }

  return {
    root,
    refresh: render,
    destroy,
    meter,
    parts: {
      empty, layout, surpriseToggle, surpriseArea, libraryBtn, tunerBtn, scroller, surpriseBar,
      ...track.parts, ...artwork.parts, ...wikiPanel.parts, ...stylizer.parts, ...waveform.parts,
      optionsBtn: npOptions.button, optionsPanel: npOptions.panel, options: npOptions.parts,
    },
    optionsPopover: npOptions,
    get timerPending() { return track.timerPending || book.timerPending; },
    get pictureLoading() { return artwork.pictureLoading; },
    get destroyed() { return destroyed; },
  };
}

/* ---------------- Mode registration ---------------- */

let session = null;
const subs = [];

function tearDown() {
  while (subs.length) { try { subs.pop()(); } catch (_) {} }
  if (session) {
    const current = session;
    session = null;
    try { current.destroy(); } catch (error) { console.error('Now Playing teardown failed:', error); }
  }
}

export function renderNowPlaying(host, options = {}) {
  tearDown();
  session = mountNowPlaying(host, options);
  const on = options.subscribe || appSubscribe;
  subs.push(on('mode-change', (mode) => {
    if (mode !== NOW_PLAYING_MODE) tearDown();
  }));
}

/** For tests: whether the tab is mounted right now. */
export function nowPlayingMounted() { return Boolean(session); }
