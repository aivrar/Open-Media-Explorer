import {
  albumsOf, artistsOf, audiobooksOf, bookAuthorsOf, bookGenresOf, booksOf, fileName, folderArtAnchors, folderTree, genresOf, groupSearch, moviesOf,
  computerAlbumKey, computerBookKey, computerFolderKeys, durationTooltip, isAudioSnippet, isAudiobook, musicOf, newestAlbums, pluralCount, prepareEntrySearch, showsOf,
  computerSearchHits, computerSortName, recentMovieEntries, recentMusicAlbums, searchGroups, sortBy, totalDurationText,
  totalLengthText, videoFileNameTitle, videosOf,
} from '../lib/computer-catalog.js';
import { droppedPlaylistItems, indexedDropRefs, mediaFiles, skippedDropMessage } from '../lib/computer-dropped-files.js';
import { exportComputerPlaylist } from '../lib/computer-client.js';
import { isM3uFileName, matchComputerM3u } from '../lib/computer-m3u.js';
import { pickPlaylistFile } from '../lib/playlist-drop.js';
import { computerLibrary } from '../lib/computer-library.js';
import {
  getComputerFolderName, onComputerFolderNamesChange, setComputerFolderName,
} from '../lib/computer-folder-names.js';
import {
  getComputerFolderView, onComputerFolderViewsChange, resetComputerFolderViewsCache, setComputerFolderView,
} from '../lib/computer-folder-views.js';
import {
  bookPlaybackOptions, bookResumeIndex, computerOpenMessage, computerQueueState,
  isComputerShuffleScopeActive, makeComputerItem, onComputerShuffleChange,
  playComputerEntries, reportMissingComputerFile, reportOfflineComputerFolder,
  runWithComputerScope,
} from '../lib/computer-play.js';
import { normalizeComputerFavoritesOrder } from '../lib/computer-favorites-order.js';
import { isCueFileName, matchCueTracks, parseCueSheet } from '../lib/cue-sheet.js';
import {
  addComputerSessionPlaylistItems, computerSessionPlaylist, computerSessionPlaylists,
  createComputerSessionPlaylist, deleteComputerSessionPlaylist, ensureComputerSessionPlaylists,
  nudgeComputerSessionPlaylistItems, removeComputerSessionPlaylistItem, removeComputerSessionPlaylistItems,
  renameComputerSessionPlaylist, reorderComputerSessionPlaylistItems,
  resolveComputerPlaylistEntries, setComputerSessionPlaylistLocked, subscribeComputerSessionPlaylists, syncLockedComputerPlaylists,
} from '../lib/computer-session-playlists.js';
import {
  bindComputerSelection, blockComputerDragOnField, clearComputerDragPayload, collectionDragPayload, createComputerSelection,
  isInternalComputerDrag, peekComputerDragPayload, readComputerDragPayload,
} from '../lib/computer-selection.js';
import { getCurrentPlaybackPosition, seekToPosition, stop as stopPlayback } from '../lib/player.js';
import {
  COMPUTER_LOCK_EVENT, hasComputerMediaLock, isComputerMediaLocked, lockComputerMediaNow, unlockComputerMedia,
} from '../lib/computer-lock.js';
import {
  addFavorites, getComputerStarsStatus, getState, isLocalFileFavorite, loadComputerStars, normalizeComputerFolderLayout, saveSettings, subscribe, withComputerStars,
} from '../lib/state.js';
import { mountAlbumGrid, mountAlbumPage } from './computer-albums.js';
import {
  mountBookGroupPage, mountBookPage, mountFolderBrowser, mountGenres, mountGroupCards, mountMovies, mountMusicCollection,
  mountShowPage, searchFolders, topFolders,
} from './computer-browse.js';
import { ALPHA_MIN_ITEMS, mountAlphaScrubber } from './computer-alpha-scrubber.js';
import { mountComputerFavorites } from './computer-favorites.js';
import { mountFilmShowcase, showcaseMovie } from './computer-film-showcase.js';
import { mountComputerFolders } from './computer-folders.js';
import { mountComputerMusicPanel } from './computer-music-panel.js';
import { toggleFocusedComputerFavorite } from './computer-star.js';
import { mountComputerPlaylist } from './computer-playlist-view.js';
import { mountComputerTable, SONG_COLUMNS, tableColumnRegistry, videoColumns } from './computer-table.js';
import { COMPUTER_FILE_VIEWS, isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';

const albumSorts = [
  ['Album A-Z', 'title', false], ['Artist A-Z', 'artist', false],
  ['Newest year', 'year', true, true], ['Recently added', 'added', true, true],
];
const movieSorts = [
  ['Title A-Z', 'title', false], ['Newest year', 'year', true, true],
  ['Recently added', 'mtime', true, true], ['Longest', 'duration', true, true],
];
const musicViews = [['albums', 'Albums'], ['artists', 'Artists'], ['songs', 'Songs'], ['genres', 'Genres'], ['folders', 'Folders']];
// The order of the "Also in" search pills.
const searchJumpViews = [['artists', 'Artists'], ['albums', 'Albums'], ['folders', 'Folders'], ['songs', 'Songs'], ['genres', 'Genres']];
const SEARCH_JUMP_DELAY_MS = 180;
const AVAILABILITY_POLL_MS = 8_000;
const AVAILABILITY_MIN_GAP_MS = 1_000;
const isSong = (entry) => entry.kind === 'audio' && !isAudiobook(entry) && !isAudioSnippet(entry);
const videoViews = [['movies', 'Movies'], ['showcase', 'Film showcase'], ['shows', 'Shows'], ['videos', 'All videos'], ['folders', 'Folders']];
const fileViews = [...COMPUTER_FILE_VIEWS, ['showcase', 'Film showcase', 'Film showcase view']];
const videoTitleViews = [['metadata', 'Titles: Metadata'], ['filename', 'Titles: File name']];
const bookViews = [['books', 'Books'], ['authors', 'Authors'], ['genres', 'Genres'], ['folders', 'Folders']];
const bookSorts = [
  ['Title A-Z', 'title', false], ['Author A-Z', 'author', false],
  ['Recently added', 'added', true, true], ['Longest', 'duration', true, true],
];
// The screen type each audiobook view shows when nothing is open.
const bookViewTypes = { books: 'audiobooks', authors: 'book-authors', genres: 'book-genres', folders: 'folders' };
const preferences = {
  kind: 'music', music: 'albums', video: 'movies', audiobook: 'books', albumSort: 0, movieSort: 0, bookSort: 0, search: '',
  videoTitles: 'metadata', fileView: 'list', folderLayout: 'inline', playlistId: '',
  songs: { column: 0, descending: false }, videos: { column: 0, descending: false },
};

export function resetComputerSessionViewForTests() {
  resetComputerFolderViewsCache({ clearSession: true });
  preferences.kind = 'music';
  preferences.fileView = 'list';
  preferences.folderLayout = 'inline';
  preferences.playlistId = '';
}
const count = (value) => (Number(value) || 0).toLocaleString();

function rectOverlap(a, b) {
  return a && b && Math.max(a.left, b.left) < Math.min(a.right, b.right)
    && Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom);
}
// The exact strings the A-Z index groups by: the ones each view sorts by.
const sortedTitle = (item) => computerSortName(item.title);
const sortedArtist = (album) => computerSortName(album.artist);
const sortedAuthor = (book) => computerSortName(book.author);
// Saved folders sort by their names, subfolders by their names on disk.
const folderSortName = (folder) => (folder.parent ? folder.defaultTitle : computerSortName(folder.title));
const columnSortNames = new WeakMap();
function columnSortName(column) {
  if (!columnSortNames.has(column)) columnSortNames.set(column, (entry) => computerSortName(column.key(entry)));
  return columnSortNames.get(column);
}
const videoTitleSource = (settings) => (settings?.computerVideoTitles === 'filename' ? 'filename' : 'metadata');
let unmount;
const lastView = new WeakMap();
// Song-list spots of the docked panel, kept for the next mount of the tab.
const lastPanelPlaces = new WeakMap();
// Scroll spot of each Computer section (Music view, Videos view, Audiobooks
// view, Favorites, and each playlist), kept across section changes and across
// leaving the Computer tab.
const lastSectionScroll = new WeakMap();

// Session playlists can be saved after Computer closes. Keep the writer
// outside renderComputer so it cannot retain the detached toolbar and panel.
function saveSessionPlaylists({ appState, onError }, locked) {
  if (appState === getState) {
    const saved = saveSettings({ computerSessionPlaylists: locked });
    if (!saved) onError?.('Playlist changes could not be saved. Check available profile space.');
    return saved;
  }
  const state = appState();
  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  state.settings.computerSessionPlaylists = locked;
}

export function renderComputer(host, deps = {}) {
  const {
    doc = host.ownerDocument, win = doc.defaultView, library = computerLibrary,
    appState = getState, onState = subscribe, play = playComputerEntries, loadImage, windowOptions, entry, droppedPlaylist, skipped = 0,
    exportPlaylist = exportComputerPlaylist,
    playbackPosition = getCurrentPlaybackPosition, seekTo = seekToPosition, locate = false,
    ...folderDeps
  } = deps;
  unmount?.();
  resetComputerFolderViewsCache();
  if (isComputerMediaLocked(appState().settings)) {
    const gate = doc.createElement('section');
    gate.className = 'computer-lock-gate';
    gate.setAttribute('aria-labelledby', 'computer-lock-title');
    gate.innerHTML = `
      <div class="computer-lock-card">
        <div class="computer-lock-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="11" width="16" height="10" rx="2"/>
            <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
          </svg>
        </div>
        <h2 id="computer-lock-title" class="computer-lock-title">Computer media is locked</h2>
        <p class="computer-lock-desc">Enter your PIN or password to browse and play your local files.</p>
        <form class="computer-lock-form" data-role="lock-form" novalidate>
          <input class="computer-lock-input" type="password" data-role="lock-input" autocomplete="off"
            placeholder="PIN or password" aria-label="Computer media PIN or password" />
          <button class="btn btn-primary" type="submit" data-role="lock-submit">Unlock</button>
        </form>
        <p class="computer-lock-error" data-role="lock-error" role="alert" hidden></p>
      </div>
    `;
    if (host.replaceChildren) host.replaceChildren(gate);
    else host.append(gate);
    const form = gate.querySelector('[data-role="lock-form"]');
    const input = gate.querySelector('[data-role="lock-input"]');
    const submit = gate.querySelector('[data-role="lock-submit"]');
    const errEl = gate.querySelector('[data-role="lock-error"]');
    let gateAlive = true;
    const reopenIfUnlocked = () => {
      if (!gateAlive || isComputerMediaLocked(appState().settings)) return;
      destroyGate();
      renderComputer(host, deps);
    };
    const unsubLock = onState(COMPUTER_LOCK_EVENT, reopenIfUnlocked);
    const unsubSettings = onState('settings-change', reopenIfUnlocked);
    const unsubMode = onState('mode-change', (mode) => {
      if (mode !== 'computer') destroyGate();
    });
    const onSubmit = async (event) => {
      event.preventDefault();
      if (!gateAlive || submit.disabled) return;
      const secret = input.value;
      if (!secret) {
        errEl.textContent = 'Enter your PIN or password.';
        errEl.hidden = false;
        input.focus?.();
        return;
      }
      submit.disabled = true;
      errEl.hidden = true;
      try {
        const ok = await unlockComputerMedia(secret, () => appState().settings, { shouldCommit: () => gateAlive });
        if (!gateAlive) return;
        if (ok) {
          reopenIfUnlocked();
          return;
        }
        errEl.textContent = 'Incorrect PIN or password.';
        errEl.hidden = false;
        input.value = '';
        input.focus?.();
      } catch (_) {
        if (!gateAlive) return;
        errEl.textContent = 'Could not verify PIN or password.';
        errEl.hidden = false;
      } finally {
        if (gateAlive) submit.disabled = false;
      }
    };
    const clearError = () => {
      errEl.hidden = true;
      errEl.textContent = '';
    };
    input.addEventListener('input', clearError);
    form.addEventListener('submit', onSubmit);
    function destroyGate() {
      if (!gateAlive) return;
      gateAlive = false;
      gate.remove?.();
      if (unmount === destroyGate) unmount = null;
      input.removeEventListener('input', clearError);
      form.removeEventListener('submit', onSubmit);
      unsubLock?.();
      unsubSettings?.();
      unsubMode?.();
    }
    unmount = destroyGate;
    input.focus?.();
    return destroyGate;
  }
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const geometry = { doc, win, appState, ...windowOptions };
  let snapshot = library.getComputerLibrary();
  let source;
  let music = [];
  let videos = [];
  let audioBooks = [];
  let unprobed = false;
  let catalog = {};
  let savedFolders;
  let offlineFolders = new Set();
  const previous = lastView.get(host);
  const trail = (!entry && previous?.trail) || [];
  let playlistReturn = previous?.playlistReturn
    ? { ...previous.playlistReturn, trail: (previous.playlistReturn.trail || []).map((page) => ({ ...page })) }
    : null;
  let restore = entry ? undefined : previous?.location;
  // The floating Folders panel always starts closed when the tab opens.
  let foldersOpen = false;
  let foldersShown = false;
  // Issue #6: the tile each Music view had pinned in the songs panel when the
  // user left it (another view, Videos or Audiobooks, a detail page, another
  // tab). It reopens the next time that view shows, so moving around never
  // drops the user back on the playing music; Close or Escape clears it.
  const panelPins = new Map(previous?.panels || []);
  // The player bar's Show in Computer, waiting for the library to load.
  let pendingLocate = locate === true ? currentId() : locate;
  // Where each tile's song list was left (computer-music-panel.js).
  const panelPlaces = lastPanelPlaces.get(host) ?? new Map();
  lastPanelPlaces.set(host, panelPlaces);
  const sectionScroll = lastSectionScroll.get(host) ?? new Map();
  lastSectionScroll.set(host, sectionScroll);
  let panelFolders = snapshot.loaded ? snapshot.folders : undefined;
  let screen;
  let screenType;
  let activePlaylistId = null;
  // The A-Z index beside the screen's main list (computer-alpha-scrubber.js).
  let alpha = null;
  let alphaSlot = false;
  let tilesUsePanel = false;
  let panelView = null;
  let railView = null;
  let mounted;
  // The last "Also in" counts (musicSearchCounts) and what they were counted from.
  let jumpCounts = null;
  let jumpTimer = null; let jumpSignature = '';
  let sortedLists = new WeakMap();
  let groupIndices = new WeakMap();
  let genreAlbums;
  let technicalDetails = technical();
  let playAttempt = 0;
  let offlineMessageTimer;
  let playErrorLiveTimer;
  let playErrorDisconnected = false;
  let screenQuery;
  let screenKind;
  let rejectionTimer;
  let rejectedNodes = [];
  let favorites = (appState().favorites || []).filter(isLocalFileFavorite);
  const initialSettings = appState().settings || {};
  if (musicViews.some(([value]) => value === initialSettings.computerMusicView)) {
    preferences.music = initialSettings.computerMusicView;
  }
  if (videoViews.some(([value]) => value === initialSettings.computerVideoView)) {
    preferences.video = initialSettings.computerVideoView;
  }
  if (bookViews.some(([value]) => value === initialSettings.computerAudiobookView)) {
    preferences.audiobook = initialSettings.computerAudiobookView;
  }
  preferences.videoTitles = videoTitleSource(initialSettings);
  preferences.folderLayout = normalizeComputerFolderLayout(initialSettings.computerFolderLayout);
  preferences.fileView = fileViews.some(([mode]) => mode === initialSettings.computerFileView)
    ? initialSettings.computerFileView : 'list';
  const playlistWriter = { appState, onError: toast };
  ensureComputerSessionPlaylists(
    () => appState().settings?.computerSessionPlaylists,
    saveSessionPlaylists.bind(null, playlistWriter),
  );
  const selection = createComputerSelection();
  const unbindSelection = bindComputerSelection(selection);
  const videoTitleOf = () => preferences.videoTitles;
  const videoTableColumns = videoColumns(videoTitleOf);
  const sortColumns = { songs: tableColumnRegistry(SONG_COLUMNS), videos: tableColumnRegistry(videoTableColumns, true) };

  function element(tag, className = '', text = '') {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function button(text, action, className = 'btn') {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function select(label, choices, selected, action) {
    const node = element('select');
    node.setAttribute('aria-label', label);
    for (const [value, text] of choices) {
      const option = element('option', '', text);
      option.value = value;
      node.append(option);
    }
    node.value = selected;
    node.addEventListener('change', () => action(node.value));
    return node;
  }

  const root = element('div', 'computer-root');
  const chips = element('div', 'computer-kinds');
  const mediaTypes = element('div', 'computer-media-types');
  mediaTypes.setAttribute('role', 'group');
  mediaTypes.setAttribute('aria-label', 'Media type');
  const personal = element('div', 'computer-personal-strip');
  personal.setAttribute('role', 'group');
  personal.setAttribute('aria-label', 'Personal collections');
  const musicChip = button('Music', () => chooseKind('music'), 'chip');
  const videoChip = button('Videos', () => chooseKind('videos'), 'chip');
  const bookChip = button('Audiobooks', () => chooseKind('audiobooks'), 'chip');
  const favoritesChip = button('Favorites', () => chooseKind('favorites'), 'chip');
  const playlistPills = element('div', 'computer-playlist-pills');
  playlistPills.setAttribute('role', 'group');
  playlistPills.setAttribute('aria-label', 'Session playlists');
  const addPlaylist = button('+ New playlist', () => {
    const created = createComputerSessionPlaylist();
    showPlaylist(created.id);
  }, 'chip computer-playlist-add');
  addPlaylist.title = 'New session playlist';
  const playlistStatus = element('span', 'computer-playlist-status');
  playlistStatus.setAttribute('role', 'status');
  playlistStatus.setAttribute('aria-live', 'polite');
  mediaTypes.append(musicChip, videoChip, bookChip);
  const tray = element('div', 'computer-playlist-tray');
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Playlists');
  const playlistLabel = element('span', 'computer-playlist-label');
  playlistLabel.textContent = 'Playlists';
  tray.append(playlistLabel, playlistPills, addPlaylist);
  personal.append(favoritesChip, tray, playlistStatus);
  chips.append(mediaTypes, personal);
  // Committing a long name on mousedown can move the next pill away before
  // mouseup. Let the click choose its target before focus commits the edit.
  chips.addEventListener('mousedown', (event) => {
    if (event.button === 0 && doc.activeElement?.matches?.('.computer-playlist-rename')
      && event.target.closest('button')) event.preventDefault();
  });
  chips.addEventListener('click', (event) => {
    if (doc.activeElement?.matches?.('.computer-playlist-rename')) event.target.closest('button')?.focus();
  }, true);
  // Declared before the first bindDrop call. bindDrop is hoisted, and the
  // New playlist button is wired while this function is still starting.
  let resetDropTarget = null;
  const droppedTracks = new WeakMap();
  bindDrop(addPlaylist, (event) => { void receiveDrop(event, null); });
  favoritesChip.setAttribute('data-favorites-drop', 'true');
  bindDrop(favoritesChip, (event) => { void receiveFavoritesDrop(event); });

  const toolbar = element('div', 'computer-toolbar');
  function chooseView(kind, value) {
    captureSectionScroll();
    stashPanel();
    musicPanel.close(false);
    preferences[kind] = value;
    if (appState === getState) {
      saveSettings(kind === 'music' ? { computerMusicView: value }
        : kind === 'audiobook' ? { computerAudiobookView: value } : { computerVideoView: value });
    }
    clearTrail();
    render(false, savedSectionScroll());
  }
  const view = select('Music view', musicViews, preferences.music, (value) => chooseView('music', value));
  const videoView = select('Video view', videoViews, preferences.video, (value) => chooseView('video', value));
  const bookView = select('Audiobook view', bookViews, preferences.audiobook, (value) => chooseView('audiobook', value));
  const searchBox = element('div', 'computer-search');
  const search = element('input');
  search.type = 'search';
  search.value = preferences.search;
  search.setAttribute('aria-keyshortcuts', 'Control+F /');
  search.addEventListener('input', () => searchFor(search.value));
  search.addEventListener('dragover', blockComputerDragOnField);
  search.addEventListener('drop', blockComputerDragOnField);
  const clear = button('Clear search', () => { searchFor(''); search.focus(); });
  clear.setAttribute('aria-label', 'Clear search');
  clear.title = 'Clear the search field';
  searchBox.append(search, clear);
  const sort = select('Sort albums', albumSorts.map(([label], index) => [String(index), label]), String(preferences.albumSort), (value) => {
    preferences.albumSort = Number(value);
    render(true);
  });
  const movieSort = select('Sort movies', movieSorts.map(([label], index) => [String(index), label]), String(preferences.movieSort), (value) => {
    preferences.movieSort = Number(value);
    render(true);
  });
  const videoTitles = select('Video titles', videoTitleViews, preferences.videoTitles, (value) => {
    if (appState === getState) saveSettings({ computerVideoTitles: value });
    setVideoTitles(value);
  });
  const bookSort = select('Sort audiobooks', bookSorts.map(([label], index) => [String(index), label]), String(preferences.bookSort), (value) => {
    preferences.bookSort = Number(value);
    render(true);
  });
  const folders = element('div', 'computer-folders');
  folders.id = 'computer-folder-panel';
  folders.tabIndex = -1;
  const folderButton = button('', () => {
    foldersOpen = !foldersOpen;
    syncFrame();
    if (foldersOpen) void library.refreshAvailability?.();
  }, 'btn computer-folders-btn');
  folderButton.setAttribute('aria-controls', folders.id);
  const folderLabel = element('span', 'computer-folders-label', 'Folders');
  const folderCount = element('span', 'computer-folders-count');
  const leds = element('span', 'computer-folders-leds');
  leds.setAttribute('aria-hidden', 'true');
  folderButton.append(folderLabel, folderCount, leds);

  function syncFolderStatus(total, offlineCount) {
    if (leds.dataset?.total === String(total) && leds.dataset.offline === String(offlineCount)) return;
    const onlineCount = total - offlineCount;
    folderCount.textContent = offlineCount > 0
      ? (onlineCount ? ` (${count(total)}, ${count(offlineCount)} offline)` : ` (${count(offlineCount)} offline)`)
      : ` (${count(total)})`;
    // Minimal DOM hosts may not aggregate text from child spans.
    if (!folderButton.childNodes) folderButton.textContent = folderLabel.textContent + folderCount.textContent;
    toggleClass(folderCount, 'sr-only', total > 0);
    toggleClass(folderButton, 'has-offline', offlineCount > 0);
    folderButton.title = offlineCount > 0
      ? `${count(offlineCount)} saved ${offlineCount === 1 ? 'folder is' : 'folders are'} not found. Open Folders and click Locate... to relink without losing cached waveforms, artwork, or bookmarks.`
      : '';
    leds.hidden = total === 0;
    if (leds.dataset) {
      leds.dataset.total = String(total);
      leds.dataset.online = String(onlineCount);
      leds.dataset.offline = String(offlineCount);
    }
    const bars = Math.min(16, total);
    // Mixed sets always show at least one bar of each color.
    const green = !offlineCount ? bars : !onlineCount ? 0
      : Math.max(1, Math.min(bars - 1, Math.round(bars * onlineCount / total)));
    leds.replaceChildren(...Array.from({ length: bars }, (_, index) =>
      element('span', 'computer-folder-led ' + (index < green ? 'is-online' : 'is-offline'))));
  }

  // With folders saved, the panel floats over the results instead of pushing them down.
  function foldersFloating() {
    return folders.getAttribute('data-floating') === 'true' && !folders.hidden;
  }

  function closeFolders(focusButton = false) {
    if (!foldersOpen) return;
    foldersOpen = false;
    syncFrame();
    if (focusButton) folderButton.focus();
  }

  // Keeps the floating panel inside the Computer page: below the Folders
  // button, never past the left or right edge (even when the toolbar wraps),
  // and never running under the floating video or off the bottom.
  function placeFolders() {
    if (!foldersFloating()) return;
    const box = root.getBoundingClientRect?.();
    const anchor = folderButton.getBoundingClientRect?.();
    if (!box || !anchor) return;
    const pad = 8;
    const gap = 6;
    const rootWidth = root.clientWidth || Math.max(0, box.right - box.left);
    const room = Math.max(0, rootWidth - pad * 2);
    const panelWidth = Math.min(folders.getBoundingClientRect?.()?.width || 620, room);
    const wanted = anchor.right - box.left - panelWidth;
    const left = Math.max(pad, Math.min(wanted, rootWidth - pad - panelWidth));
    const top = anchor.bottom - box.top + (root.scrollTop || 0) + gap;
    const rootHeight = root.clientHeight || Math.max(0, box.bottom - box.top);
    let bottom = box.top + rootHeight - pad;
    const dock = doc.querySelector?.('.video-dock');
    const dockBox = dock && !dock.hidden ? dock.getBoundingClientRect?.() : null;
    const panelLeft = box.left + left;
    if (dockBox && dockBox.bottom > dockBox.top && dockBox.right > dockBox.left
      && dockBox.left < panelLeft + panelWidth && dockBox.right > panelLeft) {
      bottom = Math.min(bottom, dockBox.top - pad);
    }
    const maxHeight = Math.max(0, Math.floor(bottom - anchor.bottom - gap));
    folders.style.setProperty('--computer-folders-top', `${Math.round(top)}px`);
    folders.style.setProperty('--computer-folders-left', `${Math.round(left + (root.scrollLeft || 0))}px`);
    folders.style.setProperty('--computer-folders-right', 'auto');
    folders.style.setProperty('--computer-folders-max-height', `${maxHeight}px`);
  }

  let favoriteIds;
  function shuffleSource() {
    switch (preferences.kind) {
      case 'music': return music;
      case 'videos': return videos;
      case 'favorites': return snapshot.items;
      default: return [];
    }
  }

  function playable(entry) {
    if (entry.error || offline(entry) || missing(entry)) return false;
    if (preferences.kind !== 'favorites') return true;
    favoriteIds ||= new Set(favorites.map((item) => item._extra?.computer?.id));
    return favoriteIds.has(entry.id) && !isAudioSnippet(entry);
  }

  // Audiobooks always play in order, so Shuffle all leaves starred books out.
  const shufflable = (entry) => playable(entry) && !isAudiobook(entry);

  function shuffleAllScope() {
    switch (preferences.kind) {
      case 'music': return { kind: 'all', key: 'all', label: 'All songs' };
      case 'videos': return { kind: 'videos', key: 'videos', label: 'All videos' };
      case 'favorites': return { kind: 'favorites', key: 'favorites', label: 'Favorites' };
      default: return null;
    }
  }

  function shuffleEverything() {
    const entries = shuffleSource().filter(shufflable);
    if (!entries.length) return;
    // The queue keeps the selected first entry when it shuffles the rest.
    const first = Math.floor(Math.random() * entries.length);
    void playFrom(entries, first, { shuffle: true }, shuffleAllScope(), shuffleAll);
  }
  const shuffleAll = button('Shuffle all', shuffleEverything, 'btn computer-shuffle-toggle');
  shuffleAll.setAttribute('aria-pressed', 'false');
  shuffleAll.title = 'Shuffle all songs';
  // Global folder-tree preference. The same key the side panel used to write,
  // so saved settings and profile backups stay compatible.
  const expandLock = {
    get: () => appState().settings?.computerFoldersExpandLock === true,
    set(value) {
      const next = value === true;
      if (appState === getState) {
        saveSettings({ computerFoldersExpandLock: next });
        return;
      }
      const settings = appState().settings;
      if (settings && typeof settings === 'object') settings.computerFoldersExpandLock = next;
    },
  };
  function expandBarsIcon() {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const make = (name) => (doc.createElementNS ? doc.createElementNS(SVG_NS, name) : doc.createElement(name));
    const svg = make('svg');
    svg.setAttribute('viewBox', '0 0 18 16');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '16');
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'currentColor');
    for (const [x, y, width] of [[2, 1, 14], [5, 4, 9], [5, 7, 9], [5, 10, 9], [2, 13, 14]]) {
      const rect = make('rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(width));
      rect.setAttribute('height', '2');
      svg.append(rect);
    }
    return svg;
  }
  const expandLockButton = element('button', 'btn computer-expand-lock');
  expandLockButton.type = 'button';
  expandLockButton.hidden = true;
  expandLockButton.setAttribute('aria-label', 'Always expand subfolders');
  expandLockButton.append(expandBarsIcon());
  expandLockButton.addEventListener('click', toggleFolderExpandLock, options);

  function fileViewIcon(mode) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS ? doc.createElementNS(ns, 'svg') : doc.createElement('svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'currentColor');
    if (mode === 'showcase') {
      const frame = doc.createElementNS?.(ns, 'path') || doc.createElement('path');
      frame.setAttribute('fill-rule', 'evenodd');
      frame.setAttribute('d', 'M0 1h16v14H0z M3 4h10v8H3z M6 5l5 3-5 3z '
        + 'M2 2h2v1H2z M7 2h2v1H7z M12 2h2v1h-2z M2 13h2v1H2z M7 13h2v1H7z M12 13h2v1h-2z');
      svg.append(frame);
      return svg;
    }
    const offsets = mode === 'grid' ? [1, 6, 11] : [1, 9];
    const size = mode === 'grid' ? 4 : 6;
    const boxes = mode === 'list'
      ? [2, 7, 12].map(y => [1, y, 14, 2])
      : offsets.flatMap(y => offsets.map(x => [x, y, size, size]));
    for (const [x, y, w, h] of boxes) {
      const rect = doc.createElementNS ? doc.createElementNS(ns, 'rect') : doc.createElement('rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(w));
      rect.setAttribute('height', String(h));
      rect.setAttribute('rx', '0.8');
      svg.append(rect);
    }
    return svg;
  }

  function supportsFileView() {
    if (content.hidden) return false;
    if (preferences.kind === 'videos' && screenType === 'folder') {
      const folder = mounted?.item;
      return Boolean(folder?.files.length || folder?.end > folder?.start || screen?.hasFiles?.());
    }
    if (screenType === 'songs' || screenType === 'videos' || screenType === 'folder'
      || screenType === 'album' || screenType === 'artist' || screenType === 'show'
      || screenType === 'favorites') return true;
    return screenType === 'folders' && !tilesUsePanel && Boolean(screen?.hasFiles?.());
  }

  function supportsShowcase(kind = preferences.kind, type = screenType) {
    return kind === 'videos' && ['videos', 'folders', 'folder'].includes(type);
  }

  function resolvedFileView(kind = preferences.kind, type = screenType, folder = mounted?.item) {
    const saved = type === 'folder' && folder ? getComputerFolderView(kind, folder) : null;
    const mode = saved ?? preferences.fileView;
    return mode === 'showcase' && !supportsShowcase(kind, type) ? 'list' : mode;
  }

  function effectiveFileView() {
    return mounted?.fileView ?? resolvedFileView();
  }

  const fileViewSwitch = element('div', 'computer-file-view-switch');
  fileViewSwitch.setAttribute('role', 'group');
  fileViewSwitch.setAttribute('aria-label', 'File view');
  fileViewSwitch.hidden = true;
  const fileViewButtons = fileViews.map(([mode, , title]) => {
    const btn = element('button', mode === 'showcase' ? 'computer-showcase-view-btn' : 'computer-file-view-btn');
    btn.type = 'button';
    if (btn.dataset) btn.dataset.fileView = mode;
    btn.setAttribute('data-file-view', mode);
    btn.setAttribute('aria-label', title);
    btn.title = title;
    btn.append(fileViewIcon(mode));
    let beforeClick;
    btn.addEventListener('pointerdown', () => { beforeClick = screenLocation(); }, options);
    btn.addEventListener('blur', () => { beforeClick = null; }, options);
    btn.addEventListener('click', () => {
      setFileView(mode, beforeClick);
      beforeClick = null;
    }, options);
    fileViewSwitch.append(btn);
    return [mode, btn];
  });

  function syncFileViewSwitch() {
    fileViewSwitch.hidden = !supportsFileView();
    const current = effectiveFileView();
    for (const [mode, btn] of fileViewButtons) {
      btn.hidden = mode === 'showcase' && !supportsShowcase();
      btn.setAttribute('aria-pressed', String(current === mode));
    }
  }

  let savingFolderView = false;
  function setFileView(next, location) {
    if (next === 'showcase' && !supportsShowcase()) return;
    const current = effectiveFileView();
    if (screenType === 'folder' && mounted?.item?.key) {
      // Even the already selected button pins an inherited view. Handle our
      // synchronous notification here so we can use the pre-click location.
      savingFolderView = true;
      try {
        if (!setComputerFolderView(preferences.kind, mounted.item.key, next)) return;
      } finally {
        savingFolderView = false;
      }
    } else {
      if (next === current) return;
      preferences.fileView = next;
      if (appState === getState) saveSettings({ computerFileView: next });
    }
    transitionFileView(current, next, location);
  }

  function transitionFileView(current, next, location) {
    if (next === current) return;
    const restorePageFocus = results.contains?.(doc.activeElement);
    const raw = location || screenLocation() || {};
    // Folder focus and the file viewport can belong to separate lists.
    // Inline cards use a prefixed key that a list of file rows cannot resolve.
    const part = raw.part === 'files' || raw.filesAnchor ? 'files'
      : raw.part === 'songs' || raw.songsAnchor ? 'songs' : null;
    const origin = part === 'files' ? raw.filesAnchor : part === 'songs' ? raw.songsAnchor : raw;
    const key = !part || raw.part === part ? raw.key : null;
    let anchorKey = origin?.anchorKey;
    let folderKey = raw.part === 'folders' && raw.key ? raw.key : null;
    if (!isThumbnailFileView(next) && typeof anchorKey === 'string' && anchorKey.startsWith('folder:')) {
      if (key == null) folderKey ??= anchorKey;
      anchorKey = key;
    }
    const anchor = folderKey != null
      ? { part: 'folders', key: folderKey.replace(/^folder:/, ''), filesTop: raw.filesTop }
      : {
        ...(part ? { part } : null),
        ...(key != null ? { key } : null),
        ...(anchorKey != null ? { anchorKey, anchorOffset: 0, anchorExact: true } : null),
      };
    const savedLocation = {
      restorePageFocus, showAction: raw.showAction,
      // Back is already the fallback when the selected nested film has no row.
      // Let the poster reclaim focus when returning to Showcase.
      heroAction: raw.heroAction === 'back' ? undefined : raw.heroAction,
      ...(raw.sort !== undefined ? { sort: raw.sort } : null),
      ...(raw.group !== undefined ? { group: raw.group } : null),
      ...(raw.foldersTop != null ? { foldersTop: raw.foldersTop } : null),
      ...(raw.foldersScrollLeft != null ? { foldersScrollLeft: raw.foldersScrollLeft } : null),
      ...(raw.filesAnchor && !String(raw.filesAnchor.anchorKey).startsWith('folder:')
        ? { filesAnchor: raw.filesAnchor } : null),
      ...(raw.albumsTop != null ? { albumsTop: raw.albumsTop } : null),
      ...anchor,
    };
    // The folder's history entry outlives view changes, including views with no file rows.
    if (screenType === 'folder' && preferences.kind === 'videos') {
      const page = trail.at(-1);
      if (current === 'showcase') page.showcaseAnchor = raw.filesAnchor;
      else if (raw.part === 'files' && raw.key != null && raw.key !== page.showcaseAnchor?.anchorKey) {
        page.showcaseAnchor = { anchorKey: raw.key };
      }
    }
    resetScreen(null);
    render(false, savedLocation, true);
    if (restorePageFocus && !results.contains?.(doc.activeElement)) screen?.focus?.(0);
  }
  const selectionBar = element('div', 'computer-selection-bar');
  selectionBar.hidden = true;
  const selectionLabel = element('span', 'computer-selection-label', '0 selected');
  const addSelection = button('Add to playlist', () => addSelectionToPlaylist());
  const clearSelection = button('Clear selection', () => selection.clear());
  clearSelection.setAttribute('aria-label', 'Clear selection');
  clearSelection.title = 'Deselect all highlighted rows (Esc)';
  selectionBar.append(selectionLabel, addSelection, clearSelection);
  selection.subscribe(syncSelectionBar);

  function syncShuffleAll() {
    const scope = shuffleAllScope();
    const active = Boolean(scope) && isComputerShuffleScopeActive(scope);
    if (active) shuffleAll.classList?.add?.('is-active');
    else shuffleAll.classList?.remove?.('is-active');
    shuffleAll.setAttribute('aria-pressed', String(active));
    if (preferences.kind === 'videos') {
      shuffleAll.title = active ? 'Shuffling all videos' : 'Shuffle all videos';
    } else if (preferences.kind === 'favorites') {
      shuffleAll.title = active ? 'Shuffling favorites' : 'Shuffle all favorites';
    } else {
      shuffleAll.title = active ? 'Shuffling all songs' : 'Shuffle all songs';
    }
  }

  function syncShuffleHighlights() {
    syncShuffleAll();
    screen?.syncShuffle?.();
    musicPanel.syncShuffle?.();
  }

  const scan = element('div', 'computer-scan');
  const phase = element('span', 'computer-scan-text');
  phase.setAttribute('role', 'status');
  const progress = element('progress');
  progress.setAttribute('aria-label', 'Tags read');
  const scanText = element('div', 'computer-scan-progress');
  scanText.append(phase, progress);
  const rescan = button('Rescan all', () => currentRescanTarget().run());
  rescan.title = 'Rescan all saved folders';
  const lockButton = button('Lock tab', () => {
    if (appState().currentItem?.source === 'computer') stopPlayback();
    lockComputerMediaNow();
  }, 'btn computer-lock-btn');
  lockButton.setAttribute('aria-label', 'Lock Computer media');
  lockButton.title = 'Lock Computer media';
  lockButton.hidden = !hasComputerMediaLock(appState().settings);
  const cancel = button('Cancel', () => library.cancel());
  scan.append(scanText, rescan, cancel);
  toolbar.append(view, videoView, bookView, searchBox, sort, movieSort, videoTitles, bookSort, fileViewSwitch, shuffleAll, expandLockButton, selectionBar, folderButton, lockButton, scan);

  const notes = element('div', 'computer-notes');
  const ffmpeg = element('div', 'computer-quiet', 'Install FFmpeg in Settings to read tags, covers and lengths.');
  const lastError = element('div', 'computer-quiet');
  const failure = element('div', 'computer-failure');
  const failureText = element('span');
  failureText.setAttribute('role', 'status');
  const retry = button('Retry', () => library.retry());
  failure.append(failureText, retry);
  const playError = element('div', 'computer-play-error');
  playError.hidden = true;
  const playErrorText = element('span', 'computer-play-error-text');
  const playErrorLive = element('span', 'sr-only');
  playErrorLive.setAttribute('role', 'status');
  playErrorLive.setAttribute('aria-live', 'polite');
  playErrorLive.setAttribute('aria-atomic', 'true');
  const openFoldersBtn = button('Open Folders', () => {
    foldersOpen = true;
    syncFrame();
    const enabled = selector => [...(folders.querySelectorAll?.(selector) || [])].find(el => !el.disabled && !el.hidden);
    const focusTarget = enabled('.computer-folder-locate') || enabled('.computer-folders-close') || folders;
    focusTarget.focus();
    clearOfflineMessage();
    void library.refreshAvailability?.();
  }, 'btn computer-play-error-action');
  openFoldersBtn.hidden = true;
  openFoldersBtn.setAttribute('aria-controls', folders.id);
  const dismissAlert = button('\u00d7', clearOfflineMessage, 'btn computer-play-error-close');
  dismissAlert.setAttribute('aria-label', 'Dismiss alert');
  dismissAlert.title = 'Dismiss';
  playError.append(playErrorText, openFoldersBtn, dismissAlert);
  notes.append(ffmpeg, lastError, failure);

  const content = element('div', 'computer-content');
  const summary = element('div', 'computer-summary computer-quiet');
  const retryStars = button('Retry', () => loadComputerStars());
  retryStars.hidden = true;
  const results = element('div', 'computer-results');
  results.tabIndex = -1;
  const resultsLayout = element('div', 'computer-results-layout');
  resultsLayout.append(results);
  // "Also in": other Music views with matches for the same search.
  const searchJumps = element('div', 'computer-search-jumps');
  searchJumps.setAttribute('role', 'group');
  searchJumps.setAttribute('aria-label', 'Matches in other views');
  searchJumps.hidden = true;
  content.append(summary, searchJumps, retryStars, resultsLayout);
  const musicPanel = mountComputerMusicPanel(resultsLayout, {
    getScreen: () => screen, play: playFrom, loadImage, currentId, technical, offline, onOffline, missing, onMissing,
    onNavigate: invalidatePlayFeedback,
    windowOptions: geometry,
    onRescanFolder(node) {
      const scope = folderScopeOfNode(node);
      if (scope?.folderId) return library.rescanFolder(scope.folderId, scope.subdir);
      if (scope?.folderIds?.length) return rescanFolderIds(scope.folderIds);
      return library.rescan();
    },
    find(type, key) {
      if (type === 'folder') return foldersFor('music').nodes.get(key);
      return groupByKey(collection(type === 'artist' ? 'artists' : `${type}s`), key);
    },
    nowPlaying: playingInRail,
    overview: musicOverview,
    places: panelPlaces,
    owned: previous?.railOwned === true,
    expandLock,
    onDockChange() {
      if (searchingTiles() && !options.signal.aborted) render(false, screenLocation());
    },
  });
  const topBar = element('div', 'computer-top-bar');
  topBar.append(chips, toolbar);
  root.append(topBar, folders, notes, playError, playErrorLive, content);
  host.append(root);
  root.addEventListener('focusin', syncPlayErrorPlacement, options);
  root.addEventListener('focusout', syncPlayErrorPlacement, options);
  root.addEventListener('scroll', syncPlayErrorPlacement, { capture: true, passive: true, signal: options.signal });
  win?.addEventListener?.('resize', syncPlayErrorPlacement, options);
  const playErrorObserver = win?.ResizeObserver && new win.ResizeObserver(syncPlayErrorPlacement);

  const folderPanel = mountComputerFolders(folders, {
    ...folderDeps, doc, initialFolders: panelFolders,
    scanning: snapshot.status?.scanning === true,
    onFoldersChanged(next) {
      panelFolders = next;
      foldersOpen = true;
      library.foldersChanged(next);
    },
    onRescan: (id) => library.rescanFolder(id),
    onRescanAll: () => library.rescan(),
    onClose: () => closeFolders(true),
  });

  function rescanFolderIds(ids) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return library.rescan();
    if (unique.length === 1) return library.rescanFolder(unique[0]);
    if (typeof library.rescanFolders === 'function') return library.rescanFolders(unique);
    return library.rescan();
  }

  function folderDisplayName(folderId) {
    const custom = getComputerFolderName(JSON.stringify([folderId]));
    if (custom) return custom;
    const found = (snapshot.folders || []).find(({ id }) => id === folderId);
    if (!found?.path) return folderId;
    return found.path.split(/[\\/]/u).filter(Boolean).at(-1) || found.path;
  }

  function folderScopeOfNode(node) {
    if (!node?.key) return null;
    try {
      const parts = JSON.parse(node.key);
      if (Array.isArray(parts) && typeof parts[0] === 'string' && parts[0]) {
        const subdir = parts.slice(1).filter((part) => typeof part === 'string' && part).join('/');
        const name = node.title || parts.at(-1) || folderDisplayName(parts[0]);
        return { folderId: parts[0], subdir, name };
      }
    } catch {
      // Fall through to entry inspection.
    }
    const entries = node.entries?.slice(node.start, node.end) || [];
    const ids = [...new Set(entries.map((entry) => entry.folder).filter(Boolean))];
    if (ids.length === 1) {
      const first = entries[0];
      const depth = computerFolderKeys(first).indexOf(node.key);
      const subdir = depth > 0 ? first.rel.split('/').slice(0, depth).join('/') : '';
      return { folderId: ids[0], subdir, name: node.title || folderDisplayName(ids[0]) };
    }
    if (ids.length > 1) return { folderIds: ids, name: node.title || 'folder' };
    return null;
  }

  function commonSubdirOf(entries) {
    if (!entries.length) return '';
    let prefix = (entries[0].rel || '').split('/').slice(0, -1);
    for (let index = 1; index < entries.length && prefix.length; index++) {
      const parts = (entries[index].rel || '').split('/').slice(0, -1);
      let matched = 0;
      while (matched < prefix.length && matched < parts.length
        && prefix[matched].toLowerCase() === parts[matched].toLowerCase()) {
        matched++;
      }
      prefix = prefix.slice(0, matched);
    }
    return prefix.filter(Boolean).join('/');
  }

  function entriesOfTrailItem(pageType, item) {
    if (!item) return [];
    if (pageType === 'album') return item.tracks || [];
    if (pageType === 'artist') return item.songs || [];
    if (pageType === 'book-author' || pageType === 'book-genre') {
      return (item.books || []).flatMap((book) => book.entries || []);
    }
    return item.entries || [];
  }

  function currentRescanTarget() {
    const saved = snapshot.folders || [];
    const savedIds = new Set(saved.map(({ id }) => id));
    const tabLabel = (kind) => (kind === 'audiobooks' ? 'audiobooks' : kind === 'videos' ? 'videos' : 'music');
    const kind = preferences.kind;
    const top = trail.at(-1);

    if (top?.type === 'folder') {
      const node = foldersFor(kind).nodes.get(top.key) || { key: top.key };
      const scope = folderScopeOfNode(node);
      if (scope?.folderId && savedIds.has(scope.folderId)) {
        return {
          label: 'Rescan folder',
          title: `Rescan only "${scope.name}"`,
          run: () => library.rescanFolder(scope.folderId, scope.subdir),
        };
      }
      if (scope?.folderIds?.length) {
        const valid = scope.folderIds.filter((id) => savedIds.has(id));
        if (valid.length && valid.length < saved.length) {
          const names = valid.map(folderDisplayName).join(', ');
          return {
            label: 'Rescan folder',
            title: `Rescan only "${scope.name}" (${names})`,
            run: () => rescanFolderIds(valid),
          };
        }
      }
    } else if (top && snapshot.loaded) {
      const { item } = resolveTrail();
      const entries = entriesOfTrailItem(top.type, item);
      const ids = [...new Set(entries.map((entry) => entry.folder).filter((id) => savedIds.has(id)))];
      if (ids.length === 1) {
        const subdir = commonSubdirOf(entries);
        const leafName = subdir
          ? (getComputerFolderName(JSON.stringify([ids[0], ...subdir.split('/')])) || subdir.split('/').at(-1))
          : folderDisplayName(ids[0]);
        return {
          label: 'Rescan folder',
          title: `Rescan only "${leafName}"`,
          run: () => library.rescanFolder(ids[0], subdir),
        };
      }
      if (ids.length > 1 && ids.length < saved.length) {
        const noun = tabLabel(kind);
        const names = ids.map(folderDisplayName).join(', ');
        return {
          label: `Rescan ${noun}`,
          title: `Rescan folders with ${noun} (${names})`,
          run: () => rescanFolderIds(ids),
        };
      }
    }

    if (kind === 'music' || kind === 'videos' || kind === 'audiobooks') {
      const tabEntries = kind === 'audiobooks' ? audioBooks
        : kind === 'videos' ? videos
        : musicOf(source || [], { includeSnippets: true });
      const ids = [...new Set(tabEntries.map((entry) => entry.folder).filter((id) => savedIds.has(id)))];
      if (ids.length > 0 && ids.length < saved.length) {
        const noun = tabLabel(kind);
        const names = ids.map(folderDisplayName).join(', ');
        return {
          label: `Rescan ${noun}`,
          title: `Rescan folders with ${noun} (${names})`,
          run: () => rescanFolderIds(ids),
        };
      }
    }

    return {
      label: 'Rescan all',
      title: 'Rescan all saved folders',
      run: () => library.rescan(),
    };
  }

  function technical() { return appState().settings?.showTechnicalDetails === true; }

  // What the unpinned music rail follows: the album (or, in Folders, the
  // folder) of the local song that is playing. Anything else shows the overview.
  function playingInRail(view) {
    const id = currentId();
    if (typeof id !== 'string' || !id.startsWith('computer:')) return null;
    catalog.musicById ||= new Map(music.map((song) => [song.id, song]));
    const song = catalog.musicById.get(id.slice('computer:'.length));
    if (!song) return null;
    if (view === 'folders') {
      const folder = foldersFor('music').nodes.get(computerFolderKeys(song).at(-1));
      return folder ? { type: 'folder', item: folder } : null;
    }
    const album = groupByKey(collection('albums'), computerAlbumKey(song));
    return album ? { type: 'album', item: album } : null;
  }

  // Count, total running time and the newest movies for the Movies rail.
  function movieOverview() {
    if (!catalog.movieOverview) {
      const movies = collection('movies');
      let duration = 0;
      let duration_estimated = false;
      for (const { entry } of movies) {
        duration += Number(entry.duration) || 0;
        duration_estimated ||= entry.duration_estimated === true;
      }
      const length = totalLengthText({ duration, duration_estimated }, true);
      catalog.movieOverview = {
        counts: [pluralCount(movies.length, 'movie')],
        length: length && `${length} in total`,
        recent: recentMovieEntries(movies, 8, offline),
      };
    }
    return catalog.movieOverview;
  }

  // Library counts, total length and the newest albums for the music rail.
  function musicOverview() {
    if (!catalog.overview) {
      const albums = collection('albums');
      let duration = 0;
      let duration_estimated = false;
      for (const song of music) {
        duration += Number(song.duration) || 0;
        duration_estimated ||= song.duration_estimated === true;
      }
      const length = totalLengthText({ duration, duration_estimated }, true);
      catalog.overview = {
        counts: [
          pluralCount(albums.length, 'album'), pluralCount(music.length, 'song'),
          pluralCount(collection('artists').length, 'artist'),
        ],
        length: length && `${length} in total`,
        recent: recentMusicAlbums(albums, 12, offline),
      };
    }
    const folderCount = snapshot.folders?.length || 0;
    if (catalog.overviewWithFolders?.folderCount !== folderCount) {
      catalog.overviewWithFolders = {
        ...catalog.overview, folderCount,
        counts: [...catalog.overview.counts, folderCount ? pluralCount(folderCount, 'folder') : ''].filter(Boolean),
      };
    }
    return catalog.overviewWithFolders;
  }

  // Refresh video titles in place, including in an open playlist.
  function setVideoTitles(value) {
    const next = videoTitleViews.some(([choice]) => choice === value) ? value : 'metadata';
    if (videoTitles.value !== next) videoTitles.value = next;
    if (preferences.videoTitles === next) return;
    preferences.videoTitles = next;
    delete catalog.movies;
    delete catalog.showcaseVideos;
    delete catalog.movieOverview;
    delete catalog.shows;
    sortedLists = new WeakMap();
    groupIndices = new WeakMap();
    if (preferences.kind === 'videos' || preferences.kind === 'playlist') render(false, screenLocation(), true);
  }
  function currentId() { return appState().currentItem?.id; }

  function setSearch(value) {
    search.value = preferences.search = value;
  }

  function clearTrail() {
    if (trail.length) setSearch(trail[0].query);
    trail.length = 0;
  }

  let statusTimer = null;
  let pillSignature = '';
  let favoritesDropSequence = 0;

  function toast(message) {
    if (controller.signal.aborted) return;
    playlistStatus.textContent = message;
    if (statusTimer != null) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusTimer = null;
      if (playlistStatus.textContent === message) playlistStatus.textContent = '';
    }, 4000);
    statusTimer?.unref?.();
  }

  function missingMessage(missing) {
    if (!missing?.length) return '';
    const shown = missing.slice(0, 3).join(', ');
    const extra = missing.length > 3 ? ` (+${missing.length - 3} more)` : '';
    return `Could not find: ${shown}${extra}.`;
  }

  function addedMessage(name, added, missing, created) {
    const noun = added === 1 ? 'track' : 'tracks';
    const lead = created ? `Created ${name} with ${added} ${noun}.` : `Added ${added} ${noun} to ${name}.`;
    const tail = missingMessage(missing);
    return tail ? `${lead} ${tail}` : lead;
  }

  function syncSelectionBar() {
    const n = selection.size();
    selectionBar.hidden = n === 0;
    selectionLabel.textContent = n === 1 ? '1 selected' : `${n} selected`;
  }

  function createPlaylistPill(id) {
    const pill = element('button');
    pill.className = 'chip computer-playlist-pill';
    pill.classList?.add?.('chip', 'computer-playlist-pill');
    pill.type = 'button';
    pill.setAttribute('data-playlist-id', id);
    if (pill.dataset) pill.dataset.playlistId = id;
    const mark = element('span', 'computer-lock-mark');
    mark.setAttribute('aria-hidden', 'true');
    pill.append(element('span', 'computer-playlist-name'), element('span', 'computer-playlist-count'), mark);
    pill.addEventListener('click', () => showPlaylist(id));
    bindDrop(pill, (event) => { void receiveDrop(event, id); });
    return pill;
  }

  function syncPlaylistPills() {
    const lists = computerSessionPlaylists();
    const addLabel = lists.length ? '+ Playlist' : '+ New playlist';
    if (addPlaylist.textContent !== addLabel) addPlaylist.textContent = addLabel;
    const signature = lists.map((playlist) => [
      playlist.id, playlist.name, playlist.items.length, playlist.locked ? 1 : 0,
      preferences.kind === 'playlist' && preferences.playlistId === playlist.id ? 1 : 0,
    ].join('\t')).join('\n');
    if (signature === pillSignature && playlistPills.children?.length === lists.length) return;
    pillSignature = signature;
    const existing = new Map([...playlistPills.children].map((pill) => [pill.getAttribute('data-playlist-id'), pill]));
    for (const [index, playlist] of lists.entries()) {
      const active = preferences.kind === 'playlist' && preferences.playlistId === playlist.id;
      const pill = existing.get(playlist.id) || createPlaylistPill(playlist.id);
      existing.delete(playlist.id);
      toggleClass(pill, 'is-active', active);
      toggleClass(pill, 'is-locked', Boolean(playlist.locked));
      pill.setAttribute('aria-pressed', String(active));
      const noun = playlist.items.length === 1 ? 'track' : 'tracks';
      pill.setAttribute('aria-label', `${playlist.name}, ${playlist.items.length} ${noun}${playlist.locked ? ', saved' : ''}`);
      pill.title = playlist.name;
      pill.dataset.playlistName = playlist.name;
      pill.dataset.playlistLocked = String(playlist.locked);
      const [name, tally, mark] = pill.children;
      name.textContent = playlist.name;
      tally.textContent = String(playlist.items.length);
      mark.hidden = !playlist.locked;
      const at = playlistPills.children[index];
      if (!at) playlistPills.append(pill);
      else if (at !== pill) playlistPills.insertBefore(pill, at);
    }
    for (const stale of existing.values()) stale.remove();
  }

  function computerDropAccepted(event) {
    return isInternalComputerDrag(event.dataTransfer)
      || Array.from(event.dataTransfer?.types || []).includes('Files') || event.dataTransfer?.files?.length > 0;
  }

  function toggleClass(node, name, on) {
    node.classList?.toggle?.(name, on);
    const names = String(node.className || '').split(' ').filter((part) => part && part !== name);
    if (on) names.push(name);
    node.className = names.join(' ');
  }

  function bindDrop(node, handler, accepts = computerDropAccepted) {
    let depth = 0;
    const mark = (on) => toggleClass(node, 'is-drop-target', on);
    const reset = () => {
      depth = 0;
      mark(false);
      if (resetDropTarget === reset) resetDropTarget = null;
    };
    node.addEventListener('dragenter', (event) => {
      if (!accepts(event)) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      if (resetDropTarget !== reset) resetDropTarget?.();
      resetDropTarget = reset;
      depth += 1;
      mark(true);
    });
    node.addEventListener('dragover', (event) => {
      if (!accepts(event)) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    node.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) reset();
    });
    node.addEventListener('drop', (event) => {
      reset();
      handler(event);
    });
  }

  function playlistFileFrom(dataTransfer, playlistId) {
    const files = [...(dataTransfer?.files || [])];
    return files.find(file => isCueFileName(file?.name))
      || (playlistId && files.find(file => isM3uFileName(file?.name)));
  }

  async function readDroppedText(file) {
    const bytes = await file.arrayBuffer();
    if (/\.m3u8$/i.test(file.name)) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_error) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  function showDroppedPlaylist(playlist, skipped) {
    toast([addedMessage(playlist.name, playlist.items.length, [], true), skippedDropMessage(skipped)].filter(Boolean).join(' '));
    selection.clear();
    showPlaylist(playlist.id);
  }

  function addPayload(playlistId, payload) {
    const items = (payload?.items || []).filter((item) => item?.ref);
    if (!items.length) {
      toast('Nothing playable to add.');
      return;
    }
    if (!playlistId) {
      const created = createComputerSessionPlaylist({ name: payload.name, items });
      showDroppedPlaylist(created, payload.skipped);
      return;
    }
    const previousCount = computerSessionPlaylist(playlistId)?.items.length || 0;
    const playlist = addComputerSessionPlaylistItems(playlistId, items);
    if (playlist) {
      toast([addedMessage(playlist.name, playlist.items.length - previousCount, [], false),
        skippedDropMessage(payload.skipped)].filter(Boolean).join(' '));
      selection.clear();
    }
  }

  async function importPlaylist(playlistId, file) {
    if (playlistId && !canImport(playlistId)) return;
    const cue = isCueFileName(file.name);
    if (!cue && !isM3uFileName(file.name)) {
      toast('Choose an .m3u, .m3u8, or .cue file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast(cue ? 'Cue sheet exceeds 8 MiB.' : 'Playlist exceeds 8 MiB.');
      return;
    }
    let text;
    try { text = await readDroppedText(file); }
    catch (_error) {
      toast(cue ? 'Could not read that cue sheet.' : 'Could not read that playlist.');
      return;
    }
    if (controller.signal.aborted) return;
    if (playlistId && !canImport(playlistId)) return;
    const sheet = cue ? parseCueSheet(text) : null;
    if (sheet && !sheet.tracks.length) {
      toast('This cue sheet has no audio tracks.');
      return;
    }
    let matched;
    try {
      matched = cue ? matchCueTracks(sheet, snapshot.items, snapshot.folders)
        : matchComputerM3u(text, snapshot.items, snapshot.folders);
    } catch (error) {
      toast(error.message);
      return;
    }
    if (!matched.items.length) {
      toast(cue ? missingMessage(matched.missing) || 'Could not find the audio files named in that cue sheet.'
        : ['No local files matched your Computer library.', missingMessage(matched.missing),
          matched.skipped ? 'Use Library to import online streams.' : ''].filter(Boolean).join(' '));
      return;
    }
    const preferred = sheet?.title || file.name.replace(/\.(cue|m3u8?)$/i, '');
    if (!playlistId) {
      const created = createComputerSessionPlaylist({ name: preferred, items: matched.items });
      toast(addedMessage(created.name, created.items.length, matched.missing, true));
      selection.clear();
      showPlaylist(created.id);
      return;
    }
    const before = computerSessionPlaylist(playlistId);
    const previousCount = before?.items.length || 0;
    const wasEmpty = previousCount === 0;
    const automatic = /^Playlist [A-Z]+$/.test(before?.name || '');
    const playlist = addComputerSessionPlaylistItems(playlistId, matched.items);
    if (!playlist) return;
    if (wasEmpty && automatic && preferred && preferred !== playlist.name) {
      renameComputerSessionPlaylist(playlist.id, preferred);
    }
    const named = computerSessionPlaylist(playlist.id) || playlist;
    const message = addedMessage(named.name, named.items.length - previousCount, matched.missing, false);
    toast(matched.skipped ? message + ' Skipped ' + matched.skipped + ' online or invalid entries.' : message);
    selection.clear();
  }

  function canImport(playlistId) {
    const playlist = computerSessionPlaylist(playlistId);
    if (playlist?.locked) toast('Unlock ' + playlist.name + ' to import a playlist.');
    return Boolean(playlist && !playlist.locked);
  }

  function droppedPayload(event) {
    return readComputerDragPayload(event.dataTransfer) || droppedTracks.get(event);
  }

  async function receiveDrop(event, playlistId) {
    const payload = droppedPayload(event);
    const file = payload?.kind === 'tracks' ? null : playlistFileFrom(event.dataTransfer, playlistId);
    if (!file && payload?.kind !== 'tracks') {
      const files = event.dataTransfer?.files;
      if (pickPlaylistFile(files)) return;
      const media = mediaFiles(files);
      if (!media.length) return;
      event.preventDefault();
      event.stopPropagation();
      addPayload(playlistId, { items: droppedPlaylistItems(media, snapshot), skipped: files.length - media.length });
      return;
    }
    clearComputerDragPayload();
    event.preventDefault?.();
    event.stopPropagation?.();
    if (file) {
      await importPlaylist(playlistId, file);
      return;
    }
    // A row dragged inside its own playlist is a reorder. Appending it would duplicate the track.
    if (payload?.source?.list === 'playlist' && payload.source.playlistId && payload.source.playlistId === playlistId) {
      reorderComputerSessionPlaylistItems(playlistId, payload.source.keys || [], computerSessionPlaylist(playlistId)?.items.length || 0);
      return;
    }
    addPayload(playlistId, payload);
  }

  async function receiveFavoritesDrop(event) {
    const payload = droppedPayload(event);
    const files = payload?.kind === 'tracks' ? [] : event.dataTransfer?.files;
    const media = pickPlaylistFile(files) ? [] : mediaFiles(files);
    if (payload?.kind !== 'tracks' && !media.length) return;
    const dropSequence = ++favoritesDropSequence;
    clearComputerDragPayload();
    event.preventDefault?.();
    event.stopPropagation?.();
    const byId = new Map((snapshot.items || []).map((entry) => [entry.id, entry]));
    const seen = new Set();
    const entries = [];
    const refs = media.length ? indexedDropRefs(media, snapshot) : (payload.items || []).map(item => item?.ref);
    const uncatalogued = media.filter((_file, i) => !refs[i]);
    for (const ref of refs) {
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      const entry = byId.get(ref);
      if (entry && !entry.error) entries.push(entry);
    }
    const skipped = skippedDropMessage((files?.length || 0) - media.length);
    let sessionMessage = '';
    if (uncatalogued.length) {
      addPayload(null, { items: droppedPlaylistItems(uncatalogued), skipped: files.length - media.length });
      sessionMessage = playlistStatus.textContent;
    }
    const report = message => {
      if (dropSequence === favoritesDropSequence) toast([message, sessionMessage || skipped].filter(Boolean).join(' '));
    };
    if (!entries.length) {
      if (!uncatalogued.length) toast('Nothing playable to add.');
      return;
    }
    const pending = withComputerStars(() => addFavorites(entries.map((entry) => makeComputerItem(entry))));
    const result = pending && typeof pending.then === 'function' ? await pending : pending;
    if (!result || result.failed) {
      report('Could not add to Favorites.');
      return;
    }
    if (result.added > 0) {
      const noun = result.added === 1 ? 'item' : 'items';
      report(`Added ${result.added} ${noun} to Favorites.`);
      return;
    }
    if (result.already > 0) {
      report('Already in Favorites.');
      return;
    }
    report('Nothing playable to add.');
  }

  function persistFavoritesOrder(ids) {
    const next = normalizeComputerFavoritesOrder(ids);
    if (appState === getState) {
      const saved = saveSettings({ computerFavoritesOrder: next });
      if (!saved) toast('Favorites order could not be saved. Check available profile space.');
      return;
    }
    const state = appState();
    if (!state.settings || typeof state.settings !== 'object') state.settings = {};
    state.settings.computerFavoritesOrder = next;
    if (screenType === 'favorites') updateFavoriteScreen(false, screenLocation());
  }

  function addToLatestPlaylist(payload) {
    if (!payload.items.length) return toast('Nothing playable to add.');
    const latest = computerSessionPlaylists().at(-1);
    if (latest) return addPayload(latest.id, payload);
    const created = createComputerSessionPlaylist({ name: payload.name, items: payload.items });
    toast(addedMessage(created.name, created.items.length, [], true));
    syncPlaylistPills();
  }

  function addSelectionToPlaylist() {
    const items = selection.items();
    if (!items.length) return;
    if (preferences.kind === 'playlist' && computerSessionPlaylist(preferences.playlistId)) {
      addPayload(preferences.playlistId, { items });
    } else {
      addToLatestPlaylist({ items });
    }
    selection.clear();
  }

  function showPlaylist(id) {
    if (!computerSessionPlaylist(id)) return;
    if (preferences.kind === 'playlist' && preferences.playlistId === id) return;
    captureSectionScroll();
    if (preferences.kind !== 'playlist') {
      playlistReturn = {
        kind: preferences.kind,
        trail: trail.map((page) => ({ ...page })),
        search: preferences.search,
        location: sectionPlace(screenLocation(musicPanel.selectedKey())),
      };
      stashPanel();
      trail.length = 0;
      musicPanel.close(false);
    }
    selection.clear();
    preferences.kind = 'playlist';
    preferences.playlistId = id;
    render(false, savedSectionScroll());
  }

  function restorePlaylistReturn() {
    const parked = playlistReturn;
    playlistReturn = null;
    preferences.kind = parked?.kind || 'music';
    preferences.playlistId = '';
    if (parked?.trail) trail.splice(0, trail.length, ...parked.trail.map((page) => ({ ...page })));
    if (parked) setSearch(parked.search || '');
    return parked?.location;
  }

  function playlistHandlers() {
    return {
      offline, missing, onOffline, onMissing,
      onNavigate: invalidatePlayFeedback,
      videoTitleSource: videoTitleOf,
      smartSource() {
        return {
          items: snapshot.items, offline, missingFiles: snapshot.missingFiles,
          favorites: new Set(favorites.map(item => item._extra?.computer?.id)),
        };
      },
      onSmart(playlist, picked, duration, type, replace) {
        const added = addComputerSessionPlaylistItems(playlist.id, picked.map(entry => ({ ref: entry.id })), { replace });
        if (!added) return false;
        const noun = type === 'music' ? 'song' : type === 'videos' ? 'video' : 'track';
        toast((replace ? 'Replaced playlist with ' : 'Added ') + picked.length + ' ' + noun + (picked.length === 1 ? '' : 's') + ' (' + totalDurationText(duration) + ')');
        return true;
      },
      selectionBar,
      windowOptions: geometry,
      currentId,
      technical,
      isCurrent(playlist, entry) {
        const queue = computerQueueState();
        return currentId() === 'computer:' + entry.id && queue?.scope?.key === playlist.id
          && queue.entries[queue.index]?.playlistKey === entry.playlistKey;
      },
      bindDrop,
      acceptsDrop: computerDropAccepted,
      onPlay(playlist, entries, index, options, target) {
        if (!entries?.[index]) return undefined;
        return playFrom(entries, index, options, { kind: 'playlist', key: playlist.id, label: playlist.name }, target);
      },
      onShuffle(playlist, entries, target) {
        if (!entries?.length) return;
        const playable = entries.filter(entry => !entry.error && !offline(entry) && !missing(entry));
        if (!playable.length) {
          if (entries.some(offline)) return onOffline(target);
          if (entries.some(missing)) return onMissing(target);
          return;
        }
        return playFrom(playable, Math.floor(Math.random() * playable.length), { shuffle: true },
          { kind: 'playlist', key: playlist.id, label: playlist.name }, target);
      },
      onImport(playlist, file) { void importPlaylist(playlist.id, file); },
      async onExport(playlist) {
        try {
          const { filename, exported, skipped } = await exportPlaylist(playlist);
          const noun = exported === 1 ? 'track' : 'tracks';
          toast('Saved ' + filename + ' in Downloads (' + exported + ' ' + noun + ').'
            + (skipped ? ' Skipped ' + skipped + '.' : ''));
        } catch (error) {
          toast(error?.message || 'Could not export the playlist to Downloads.');
        }
      },
      onLock(playlist, locked) {
        if (setComputerSessionPlaylistLocked(playlist.id, locked) && locked
            && playlist.items.some(item => item.ref.startsWith('dropped:'))) {
          toast('Playlist saved. Dropped files are session-only and will be skipped on restart.');
        }
      },
      onRename(playlist, name) { renameComputerSessionPlaylist(playlist.id, name); },
      onRemovePlaylist(playlist) {
        if (deleteComputerSessionPlaylist(playlist.id)) sectionScroll.delete(`playlist:${playlist.id}`);
      },
      onRemove(playlist, entry) {
        removeComputerSessionPlaylistItem(playlist.id, entry.playlistKey);
      },
      onRemoveSelected(playlist) {
        const token = `playlist:${playlist.id}`;
        if (!selection.owns(token) || !selection.size()) return;
        removeComputerSessionPlaylistItems(playlist.id, selection.keys());
      },
      onReorder(playlist, keys, toIndex) {
        reorderComputerSessionPlaylistItems(playlist.id, keys, toIndex);
      },
      onNudge(playlist, keys, delta) {
        nudgeComputerSessionPlaylistItems(playlist.id, keys, delta);
      },
      readPayload: droppedPayload,
      onDrop(event, playlist) { void receiveDrop(event, playlist?.id); },
    };
  }

  function sectionScrollKey() {
    if (preferences.kind === 'playlist') return `playlist:${preferences.playlistId || ''}`;
    if (preferences.kind === 'music') return `music:${preferences.music}`;
    if (preferences.kind === 'videos') return `videos:${preferences.video}`;
    if (preferences.kind === 'audiobooks') return `audiobooks:${preferences.audiobook}`;
    return preferences.kind || 'music';
  }

  function sectionPlace(location) {
    if (!location || typeof location !== 'object') return null;
    if (location.anchorKey != null) return { ...location, anchorExact: true };
    if (location.top == null && location.key == null) return null;
    return { ...location };
  }

  // The list on screen, or the list under an open page. Saved before the
  // section changes and put back after the rail has docked (render's second
  // pass), the same way a return to the Computer tab restores its place.
  function captureSectionScroll() {
    const origin = trail[0];
    const place = sectionPlace(origin ? origin.origin : screenLocation(musicPanel.selectedKey()));
    if (place) sectionScroll.set(sectionScrollKey(), { query: origin?.query ?? preferences.search, place });
  }

  function savedSectionScroll() {
    const saved = sectionScroll.get(sectionScrollKey());
    // Playlists always display every track, even if the previous tab had a query.
    if (preferences.kind === 'playlist' || saved?.query === preferences.search) return saved?.place;
    return undefined;
  }

  function chooseKind(kind) {
    if (preferences.kind === kind) return;
    captureSectionScroll();
    if (preferences.kind === 'playlist') {
      const parked = playlistReturn;
      if (parked && parked.kind === kind) {
        playlistReturn = null;
        preferences.kind = kind;
        preferences.playlistId = '';
        trail.splice(0, trail.length, ...parked.trail.map((page) => ({ ...page })));
        setSearch(parked.search || '');
        musicPanel.close(false);
        render(false, parked.location);
        return;
      }
      playlistReturn = null;
      preferences.playlistId = '';
    }
    stashPanel();
    musicPanel.close(false);
    preferences.kind = kind;
    clearTrail();
    render(false, savedSectionScroll());
  }

  // Keeps the pinned tile of the view being left, for its next showing.
  function stashPanel() {
    const pinned = panelView && musicPanel.snapshot();
    if (pinned) panelPins.set(panelView, pinned);
  }

  function open(type, key, origin) {
    musicPanel.stopFollowing();
    stashPanel();
    trail.push({ type, key, origin, query: preferences.search });
    setSearch('');
    render(true);
    screen?.focus?.();
  }

  function goBack(depth, skipRowFocus = false) {
    const [{ origin, query }] = trail.splice(depth);
    setSearch(query);
    if (skipRowFocus) results.focus({ preventScroll: true });
    render(false, skipRowFocus ? { ...origin, key: undefined, anchorKey: undefined } : origin);
  }

  function back(event) {
    if (overlayOpen(doc.activeElement)) return;
    if (musicPanel.hasDetails()) musicPanel.close();
    else if (trail.length) goBack(trail.length - 1, event?.type === 'dblclick');
    else screen?.close?.();
  }

  function goToFolder(key) {
    if (!overlayOpen(doc.activeElement)) goBack(key == null ? 0 : trail.findIndex((page) => page.key === key) + 1);
  }

  function canGoBack() { return Boolean(trail.length || musicPanel.hasDetails() || screen?.hasDetails?.()); }

  function overlayOpen(target) {
    const picture = doc.getElementById?.('picture-panel');
    return doc.fullscreenElement?.id === 'video-dock' || doc.getElementById?.('app')?.inert || doc.querySelector?.('dialog[open]')
      || picture?.matches?.(':popover-open') || picture?.contains?.(target);
  }

  function inputFocused(target) {
    return target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
  }

  // These four document and window listeners are named and removed by hand in
  // destroy(); an abort signal alone could leave keydown attached on Node 24.
  function onDocKeydown(event) {
    if (event.defaultPrevented || event.isComposing) return;
    const target = doc.activeElement || event.target;
    if (overlayOpen(target)) return;
    const key = event.key;
    if (key === 'Escape' && target === search && preferences.search) {
      event.preventDefault();
      searchFor('');
    } else if (key === 'Escape' && selection.size()) {
      event.preventDefault();
      selection.clear();
    } else if (key === 'Escape' && foldersFloating() && (target === doc.body || root.contains(target))) {
      event.preventDefault();
      closeFolders(true);
    } else if (canGoBack() && (key === 'BrowserBack' || (event.altKey && key === 'ArrowLeft')
      || (key === 'Escape' && (target === doc.body || root.contains(target))))) {
      event.preventDefault();
      back();
    } else if (!toolbar.hidden && !inputFocused(target)
      && ((event.ctrlKey && !event.altKey && key?.toLowerCase() === 'f')
        || (key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey))) {
      event.preventDefault();
      search.focus();
    } else if (root.contains(target) && !inputFocused(target) && !event.ctrlKey && !event.altKey && !event.metaKey
      && !event.shiftKey && !event.repeat && key?.toLowerCase() === 'f' && toggleFocusedComputerFavorite(target)) {
      event.preventDefault();
    }
  }
  function onDocPointerDown(event) {
    const target = event.target;
    if (!foldersFloating() || folders.contains(target) || folderButton.contains(target)) return;
    // The player EQ menu supplies presets to this panel's drop targets.
    if (overlayOpen(target) || target?.closest?.('.eq-quick-menu, #player-eq-quick')) return;
    closeFolders(false);
  }
  function onWinMouseUp(event) {
    if (!canGoBack() || event.button !== 3 || overlayOpen(doc.activeElement)) return;
    event.preventDefault();
    back();
  }
  let lastAvailabilityRefresh = -Infinity;
  function canRefreshAvailability() {
    if (controller.signal.aborted || doc.visibilityState === 'hidden' || snapshot.status?.scanning) return false;
    return (savedFolders?.length || snapshot.folders?.length || 0) > 0;
  }
  function refreshAvailabilityNow({ debounce = false } = {}) {
    if (!canRefreshAvailability()) return;
    const now = Date.now();
    if (debounce && now - lastAvailabilityRefresh < AVAILABILITY_MIN_GAP_MS) return;
    lastAvailabilityRefresh = now;
    void library.refreshAvailability?.();
  }
  function onWinFocus() {
    refreshAvailabilityNow({ debounce: true });
  }
  function onDocVisibilityChange() {
    if (doc.visibilityState === 'hidden') return;
    refreshAvailabilityNow({ debounce: true });
  }
  const startAvailabilityInterval = typeof win?.setInterval === 'function'
    ? (fn, ms) => win.setInterval(fn, ms)
    : typeof globalThis.setInterval === 'function'
      ? (fn, ms) => {
        const handle = globalThis.setInterval(fn, ms);
        handle?.unref?.();
        return handle;
      }
      : null;
  const stopAvailabilityInterval = typeof win?.clearInterval === 'function'
    ? (handle) => win.clearInterval(handle)
    : typeof globalThis.clearInterval === 'function'
      ? (handle) => globalThis.clearInterval(handle)
      : () => {};
  let availabilityTimer = startAvailabilityInterval
    ? startAvailabilityInterval(() => refreshAvailabilityNow(), AVAILABILITY_POLL_MS)
    : null;
  function finishDrag() {
    screen?.hideDropLine?.();
    resetDropTarget?.();
    clearComputerDragPayload();
  }
  function captureDrop(event) {
    // A drop may remove its source or stop bubbling, so dragend is not a
    // reliable cleanup point. Keep the in-memory fallback for this event only.
    if (isInternalComputerDrag(event.dataTransfer)) {
      blockComputerDragOnField(event);
      const payload = peekComputerDragPayload();
      if (payload) droppedTracks.set(event, payload);
    }
    finishDrag();
  }
  function cancelDrag(event) {
    if (event.key === 'Escape') finishDrag();
  }
  function leaveDrag(event) {
    if (!event.relatedTarget) resetDropTarget?.();
  }
  function afterDrag(event) {
    if (event.buttons === 0 && (resetDropTarget || peekComputerDragPayload())) finishDrag();
  }
  doc.addEventListener?.('keydown', onDocKeydown);
  win?.addEventListener?.('keydown', cancelDrag, { capture: true });
  doc.addEventListener?.('dragend', finishDrag, { capture: true });
  doc.addEventListener?.('dragleave', leaveDrag, { capture: true });
  doc.addEventListener?.('drop', captureDrop, { capture: true });
  doc.addEventListener?.('pointermove', afterDrag);
  win?.addEventListener?.('blur', finishDrag);
  doc.addEventListener?.('pointerdown', onDocPointerDown, { capture: true });
  doc.addEventListener?.('visibilitychange', onDocVisibilityChange);
  win?.addEventListener?.('resize', placeFolders);
  win?.addEventListener?.('mouseup', onWinMouseUp);
  win?.addEventListener?.('focus', onWinFocus);
  // A wrapping toolbar or a resized page moves the Folders button while the panel is open.
  let toolbarObserver = null;
  function syncFoldersObserver(active) {
    if (active) {
      if (!toolbarObserver && win?.ResizeObserver) {
        toolbarObserver = new win.ResizeObserver(() => placeFolders());
        const dock = doc.querySelector?.('.video-dock');
        if (dock) toolbarObserver.observe(dock);
        toolbarObserver.observe(toolbar);
        toolbarObserver.observe(root);
      }
    } else if (toolbarObserver) {
      toolbarObserver.disconnect();
      toolbarObserver = null;
    }
  }

  function searchFor(value) {
    setSearch(value);
    render(true);
  }

  function clearRejectionFlash() {
    clearTimeout(rejectionTimer);
    rejectionTimer = undefined;
    for (const node of rejectedNodes) node.classList.remove('is-play-rejected');
    rejectedNodes = [];
  }

  function syncPlayErrorAction() {
    openFoldersBtn.hidden = playError.hidden || !playErrorDisconnected || !folders.hidden || !snapshot.folders.length;
  }

  function syncPlayErrorPlacement(event) {
    if (playError.hidden) return;
    const topOffset = (topBar.offsetTop || 0) + (topBar.offsetHeight || 0);
    if (topOffset > 0) root.style.setProperty('--computer-toast-top', `${topOffset + 6}px`);
    // Keep the button under the pointer through focusout and focusin during a click.
    const active = doc.activeElement;
    if (active && playError.contains(active)) return;
    if (event?.type === 'focusout' && playError.contains(event.relatedTarget)) return;
    playError.classList.remove('is-bottom');
    if (!active || !root.contains(active) || topBar.contains(active)) return;
    if (rectOverlap(active.getBoundingClientRect?.(), playError.getBoundingClientRect?.())) {
      playError.classList.add('is-bottom');
    }
  }

  function clearOfflineMessage() {
    if (!options.signal.aborted && (doc.activeElement === openFoldersBtn || doc.activeElement === dismissAlert)) {
      folderButton.focus({ preventScroll: true });
    }
    clearTimeout(offlineMessageTimer);
    offlineMessageTimer = undefined;
    clearTimeout(playErrorLiveTimer);
    playErrorLiveTimer = undefined;
    playErrorLive.textContent = '';
    playErrorDisconnected = false;
    playErrorText.textContent = '';
    playError.hidden = openFoldersBtn.hidden = true;
    playErrorObserver?.disconnect();
    playError.classList.remove('is-bottom');
    clearRejectionFlash();
  }

  function invalidatePlayFeedback() {
    playAttempt++;
    clearOfflineMessage();
  }

  function targetRow(target) {
    return target?.closest?.('tr') || (target?.tagName === 'TR' ? target : null);
  }

  function showPlayError(message, {
    target, targetProvided = target !== undefined, expectedRowIdentity, disconnected = false, transient = false,
  } = {}) {
    clearOfflineMessage();
    playError.dataset.tone = 'danger';
    playError.hidden = false;
    playErrorText.textContent = message;
    playErrorDisconnected = Boolean(disconnected);
    syncPlayErrorAction();
    syncPlayErrorPlacement();
    playErrorObserver?.observe(topBar);
    playErrorObserver?.observe(notes);
    playErrorObserver?.observe(playError);
    // Give assistive technology a separate update even on an identical retry.
    playErrorLiveTimer = setTimeout(() => {
      playErrorLiveTimer = undefined;
      if (!options.signal.aborted && !playError.hidden) playErrorLive.textContent = message;
    }, 50);
    if (!transient) return;

    const active = doc.activeElement;
    let flashTarget = null;
    if (!targetProvided) {
      if (results.contains(active)) flashTarget = active?.closest?.('tr, .computer-album-card, button');
    } else if (target && target.isConnected !== false && root.contains(target)
        && (expectedRowIdentity === undefined || targetRow(target)?.dataset?.rowIdentity === expectedRowIdentity)) {
      flashTarget = target;
    }
    rejectedNodes.push(playError);
    if (flashTarget) {
      rejectedNodes.push(flashTarget);
      const rowPlay = flashTarget.querySelector?.('.computer-row-play');
      if (rowPlay) rejectedNodes.push(rowPlay);
    }
    if (!toolbar.hidden && !folderButton.hidden && (disconnected || folderButton.classList.contains('has-offline'))) {
      rejectedNodes.push(folderButton);
    }
    // Flush the class removal once so even a rapid retry restarts the flash.
    void playError.offsetWidth;
    for (const node of rejectedNodes) node.classList.add('is-play-rejected');
    rejectionTimer = setTimeout(clearRejectionFlash, 850);
    offlineMessageTimer = setTimeout(clearOfflineMessage, 5_000);
  }

  function onOffline(target) {
    playAttempt++;
    reportOfflineComputerFolder();
    showPlayError(computerOpenMessage({ code: 'COMPUTER_FOLDER_OFFLINE' }), { target, disconnected: true, transient: true });
    return false;
  }

  function onMissing(target) {
    playAttempt++;
    reportMissingComputerFile();
    showPlayError(computerOpenMessage({ code: 'COMPUTER_FILE_GONE' }), { target, transient: true });
    return false;
  }

  function offline(entry) { return offlineFolders.has(entry?.folder); }
  function missing(entry) { return Boolean(entry?.missing || (entry?.id != null && snapshot.missingFiles?.has(entry.id))); }

  function screenLocation(preferredKey) {
    const base = screen?.location?.() || screen?.focusedRow?.()
      || (screen?.viewport && { top: screen.position?.() ?? screen.viewport.scrollTop });
    const anchor = screen?.captureAnchor?.(preferredKey);
    if (!anchor) return base;
    return base ? { ...base, ...anchor } : { top: screen?.position?.() ?? 0, ...anchor };
  }

  function playFrom(entries, index, opts, scope, target) {
    if (offline(entries[index])) return onOffline(target);
    if (missing(entries[index])) return onMissing(target);
    const attempt = ++playAttempt;
    const targetProvided = target !== undefined;
    const expectedRowIdentity = targetRow(target)?.dataset?.rowIdentity;
    clearOfflineMessage();
    const resolvedScope = scope ?? opts?.scope ?? null;
    let refused = false;
    function onSelectionRefusal({ message, disconnected }) {
      if (options.signal.aborted || attempt !== playAttempt) return;
      refused = true;
      showPlayError(message, { target, targetProvided, expectedRowIdentity, disconnected: Boolean(disconnected), transient: true });
    }
    function failed() {
      if (!refused && !options.signal.aborted && attempt === playAttempt) {
        showPlayError('This file could not be played.');
      }
      return false;
    }
    try {
      const result = runWithComputerScope(resolvedScope, () => play(entries, index, opts), onSelectionRefusal);
      return Promise.resolve(result).then(value => refused ? false : value, failed);
    } catch {
      return failed();
    }
  }

  // Play folder in the Audiobooks folder view. A folder that holds exactly one
  // book plays as that book, so resume and bookmarks follow the book; other
  // folders skip files that are gone or unreadable, keeping the chosen one so
  // an offline pick still reports the missing drive.
  function playBookFolder(entries, index, opts, scope, target) {
    const chosen = entries[index];
    if (!chosen) return undefined;
    const key = computerBookKey(chosen);
    const book = opts?.shuffle !== true && entries.every((entry) => computerBookKey(entry) === key)
      ? groupByKey(collection('audiobooks'), key) : null;
    if (book && book.entries.length === entries.length) {
      const ids = new Set(book.entries.map((entry) => entry.id));
      const at = book.entries.findIndex((entry) => entry.id === chosen.id);
      if (at >= 0 && entries.every((entry) => ids.has(entry.id))) {
        const resumeAt = opts?.resume ? bookResumeIndex(book) : -1;
        const targetIndex = resumeAt >= 0 ? resumeAt : at;
        const { resume: _resume, ...playOpts } = opts || {};
        return playFrom(book.entries, targetIndex, { ...bookPlaybackOptions(book), ...playOpts }, undefined, target);
      }
    }
    const list = entries.filter((entry) => entry === chosen
      || (!entry.error && !offline(entry) && !missing(entry)));
    return playFrom(list, list.indexOf(chosen), opts, scope, target);
  }

  function showBrowser() {
    return (snapshot.loaded && snapshot.folders.length > 0) || favorites.length > 0
      || preferences.kind === 'favorites' || preferences.kind === 'playlist' || computerSessionPlaylists().length > 0;
  }

  function syncFavoriteChip() {
    const active = preferences.kind === 'favorites';
    const label = `Favorites ${count(favorites.length)}`;
    if (favoritesChip.textContent !== label) favoritesChip.textContent = label;
    favoritesChip.hidden = false;
    toggleClass(favoritesChip, 'is-active', active);
    favoritesChip.setAttribute('aria-pressed', String(active));
  }

  function syncExpandLockButton() {
    const on = expandLock.get() === true;
    const foldersView = preferences.kind === 'music' && preferences.music === 'folders';
    expandLockButton.hidden = !foldersView;
    expandLockButton.setAttribute('aria-pressed', on ? 'true' : 'false');
    expandLockButton.title = on ? 'Always expand subfolders: on' : 'Always expand subfolders';
  }

  function toggleFolderExpandLock() {
    const next = expandLock.get() !== true;
    expandLock.set(next);
    syncExpandLockButton();
    if (next) musicPanel.expandOpenTree();
  }

  function syncFrame() {
    const { status, error, items, folders: saved } = snapshot;
    const browsing = showBrowser();
    mediaTypes.hidden = toolbar.hidden = content.hidden = !browsing;
    folders.setAttribute('data-empty-state', String(!browsing && snapshot.loaded && !saved.length));
    folders.hidden = browsing && !foldersOpen && saved.length > 0;
    syncPlayErrorAction();
    folders.setAttribute('data-floating', String(browsing && saved.length > 0));
    folderButton.setAttribute('aria-expanded', String(!folders.hidden));
    const shown = foldersFloating();
    folderPanel.setOpen(shown);
    syncFoldersObserver(shown);
    if (shown && !foldersShown) placeFolders();
    foldersShown = shown;
    syncFolderStatus(saved.length, offlineFolders.size);
    const kind = preferences.kind;
    for (const [chip, type, label, total] of [
      [musicChip, 'music', 'Music', music.length],
      [videoChip, 'videos', 'Videos', videos.length],
      [bookChip, 'audiobooks', 'Audiobooks', audioBooks.length],
    ]) {
      const active = kind === type;
      chip.hidden = type !== 'music' && !total;
      chip.textContent = `${label} ${count(total)}`;
      chip.className = active ? 'chip is-active' : 'chip';
      chip.setAttribute('aria-pressed', String(active));
    }
    syncFavoriteChip();
    view.hidden = kind !== 'music';
    videoView.hidden = kind !== 'videos';
    videoTitles.hidden = kind !== 'videos';
    if (videoTitles.value !== preferences.videoTitles) videoTitles.value = preferences.videoTitles;
    bookView.hidden = kind !== 'audiobooks';
    if (view.value !== preferences.music) view.value = preferences.music;
    if (videoView.value !== preferences.video) videoView.value = preferences.video;
    if (bookView.value !== preferences.audiobook) bookView.value = preferences.audiobook;
    sort.hidden = kind !== 'music' || preferences.music !== 'albums' || trail.length > 0;
    movieSort.hidden = kind !== 'videos' || preferences.video !== 'movies';
    bookSort.hidden = kind !== 'audiobooks' || preferences.audiobook !== 'books' || trail.length > 0;
    searchBox.hidden = kind === 'playlist';
    shuffleAll.hidden = kind === 'playlist' || !shuffleSource().some(shufflable);
    syncShuffleAll();
    syncExpandLockButton();
    syncFileViewSwitch();
    syncPlaylistPills();
    search.placeholder = `Search ${kind}`;
    search.setAttribute('aria-label', search.placeholder);
    clear.hidden = !preferences.search;

    const scanning = status?.scanning === true;
    musicPanel.setScanning(scanning);
    folderPanel.setScanning(scanning);
    const walking = scanning && status.phase === 'walking';
    const reading = scanning && status.phase === 'reading';
    const cancelling = scanning && status.phase === 'cancelling';
    const text = walking
      ? (status.files_found > 0 ? `Looking for files... ${count(status.files_found)} found` : 'Looking for files...')
      : reading ? `Reading tags ${count(status.files_read)} of ${count(status.files_to_read)}`
      : cancelling ? 'Stopping...' : '';
    if (phase.textContent !== text) phase.textContent = text;
    scanText.hidden = !text;
    progress.hidden = !reading;
    if (reading) {
      progress.max = Math.max(1, Number(status.files_to_read) || 0);
      progress.value = Number(status.files_read) || 0;
    }
    cancel.hidden = !scanning || cancelling;
    rescan.hidden = scanning;
    const rescanTarget = currentRescanTarget();
    if (rescan.textContent !== rescanTarget.label) rescan.textContent = rescanTarget.label;
    if (rescan.title !== rescanTarget.title) rescan.title = rescanTarget.title;
    ffmpeg.hidden = !items.length || status?.ffprobe !== false || !unprobed;
    lastError.textContent = status?.last_error || '';
    failureText.textContent = error || '';
    failure.hidden = !error;
    syncPlayErrorPlacement();
  }

  function resetScreen(type, { preserveAttempt = false, preserveFeedback = false } = {}) {
    if (!preserveAttempt || options.signal.aborted) playAttempt++;
    if (!preserveFeedback || options.signal.aborted) clearOfflineMessage();
    if (type !== 'playlist') activePlaylistId = null;
    alpha?.destroy();
    alpha = null;
    screen?.destroy();
    screen = null;
    screenType = type;
    mounted = null;
  }

  // One cached search pass over every file (computerSearchHits): each view
  // and the "Also in" counts read it, and a longer query narrows the last one.
  function searchHits(text) {
    return computerSearchHits(source, text);
  }

  function albumMatches(album, named, hits) {
    return Boolean(named?.(album)) || album.tracks.some(hits.has);
  }

  // How many matches each Music view shows for `text`, by the views' own
  // rules. The first count builds the other views' lists once.
  function musicSearchCounts(text, hits) {
    const tree = foldersFor('music');
    const albumList = collection('albums');
    const named = groupSearch(text);
    let songs = 0;
    for (const entry of hits.hits) if (isSong(entry)) songs++;
    let albums = 0;
    for (const album of albumList) if (albumMatches(album, named, hits)) albums++;
    const counts = {
      songs, albums,
      artists: searchGroups(collection('artists'), text, hits).length,
      genres: searchGroups(collection('genres'), text, hits).length,
      folders: searchFolders(tree.roots, text, hits).length,
    };
    jumpCounts = { hits, tree, albums: albumList, counts };
    return counts;
  }

  // The "Also in" pills. Counts known for this search show at once (a view
  // switch); new ones wait for a pause in typing, so keystrokes never pay
  // for the other views or offer shortcuts with stale counts.
  function syncSearchJumps({ now = false } = {}) {
    if (jumpTimer !== null) clearTimeout(jumpTimer);
    jumpTimer = null;
    const text = preferences.search;
    const show = preferences.kind === 'music' && !trail.length && !content.hidden && Boolean(text.trim());
    const hits = show ? searchHits(text) : null;
    if (!hits) {
      drawSearchJumps(null);
      return;
    }
    const known = jumpCounts?.hits === hits && jumpCounts.tree === catalog.musicFolders
      && jumpCounts.albums === catalog.albums;
    if (known || now) {
      drawSearchJumps(known ? jumpCounts.counts : musicSearchCounts(text, hits));
      return;
    }
    drawSearchJumps(null);
    jumpTimer = setTimeout(() => {
      jumpTimer = null;
      if (!controller.signal.aborted) syncSearchJumps({ now: true });
    }, SEARCH_JUMP_DELAY_MS);
  }

  // Kept while the pills stay the same, so a focused pill survives a redraw.
  function drawSearchJumps(counts) {
    const pills = counts ? searchJumpViews.filter(([value]) => value !== preferences.music && counts[value] > 0) : [];
    const signature = pills.map(([value]) => `${value}:${counts[value]}`).join('|');
    if (jumpSignature === signature) return;
    jumpSignature = signature;
    if (!pills.length && searchJumps.contains?.(doc.activeElement)) search.focus({ preventScroll: true });
    searchJumps.hidden = !pills.length;
    if (!pills.length) {
      searchJumps.replaceChildren();
      return;
    }
    searchJumps.replaceChildren(element('span', 'computer-search-jumps-label', 'Also in:'), ...pills.map(([value, name]) => {
      const pill = button(`${name} (${count(counts[value])})`, () => jumpToView(value), 'computer-search-jump');
      if (pill.dataset) pill.dataset.view = value; else pill.setAttribute?.('data-view', value);
      pill.title = `Show ${name.toLowerCase()} matching this search`;
      return pill;
    }));
  }

  // A pill switches the Music view and keeps the search.
  function jumpToView(value) {
    if (preferences.kind !== 'music' || preferences.music === value) return;
    chooseView('music', value);
    screen?.focus?.(0);
  }

  function filteredList(list, choice, key, numeric, isAlbums = false, getEntry) {
    let sorted = sortedLists.get(list);
    if (sorted?.choice !== choice) {
      const entries = sortBy(list, key, { numeric, descending: choice.descending ?? choice[3] });
      let duration = 0;
      let duration_estimated = false;
      if (!isAlbums && !getEntry) {
        for (const entry of entries) {
          duration += Number(entry.duration) || 0;
          duration_estimated ||= entry.duration_estimated === true;
        }
      }
      sorted = { choice, entries, duration, duration_estimated };
      sortedLists.set(list, sorted);
    }
    const text = preferences.search;
    if (sorted.filtered?.text === text) return sorted.filtered;
    // Music views share their search pass. Video typing only scans videos.
    const hits = preferences.kind === 'videos' ? computerSearchHits(videos, text) : searchHits(text);
    if (!hits) {
      const { entries, duration, duration_estimated } = sorted;
      sorted.filtered = { text, entries, duration, duration_estimated };
      return sorted.filtered;
    }
    const named = isAlbums ? groupSearch(text) : null;
    let duration = 0;
    let duration_estimated = false;
    const entries = sorted.entries.filter((item) => {
      if (isAlbums) return albumMatches(item, named, hits);
      if (!hits.has(getEntry ? getEntry(item) : item)) return false;
      if (!getEntry) {
        duration += Number(item.duration) || 0;
        duration_estimated ||= item.duration_estimated === true;
      }
      return true;
    });
    sorted.filtered = { text, entries, duration, duration_estimated };
    return sorted.filtered;
  }

  function foldersFor(kind) {
    const key = kind === 'videos' ? 'videoFolders' : kind === 'audiobooks' ? 'bookFolders' : 'musicFolders';
    if (!catalog[key]) {
      const entries = kind === 'videos' ? videos : kind === 'audiobooks' ? audioBooks
        : musicOf(snapshot.items, { includeSnippets: true });
      const tree = folderTree(snapshot.folders, entries, { folderName: getComputerFolderName });
      const anchors = catalog.folderArt ||= folderArtAnchors(snapshot.items);
      for (const [key, folder] of tree.nodes) folder.artEntryId = anchors.get(key);
      catalog[key] = tree;
    }
    return catalog[key];
  }

  function collection(type) {
    switch (type) {
      case 'albums': return catalog.albums ||= albumsOf(music);
      case 'artists': return catalog.artists ||= artistsOf(music);
      case 'genres': return catalog.genres ||= genresOf(music);
      case 'shows': return catalog.shows ||= showsOf(videos);
      case 'audiobooks': return catalog.books ||= booksOf(audioBooks);
      case 'book-authors': return catalog.bookAuthors ||= bookAuthorsOf(collection('audiobooks'));
      case 'book-genres': return catalog.bookGenres ||= bookGenresOf(collection('audiobooks'));
      case 'movies': return catalog.movies ||= moviesOf(videos).map((entry) => {
        const filename = preferences.videoTitles === 'filename' ? videoFileNameTitle(entry).trim() : '';
        const title = filename || entry.title?.trim() || fileName(entry).trim() || 'Unknown movie';
        return { key: entry.id, title, artEntryId: entry.id, error: entry.error, entry };
      });
    }
  }

  function sortedBooks() {
    const choice = bookSorts[preferences.bookSort] || bookSorts[0];
    const list = collection('audiobooks');
    let sorted = sortedLists.get(list);
    if (sorted?.choice !== choice) {
      sorted = { choice, entries: sortBy(list, (book) => book[choice[1]], { numeric: choice[2], descending: choice[3] }) };
      sortedLists.set(list, sorted);
    }
    return sorted.entries;
  }

  function groupByKey(list, key) {
    if (!groupIndices.has(list)) groupIndices.set(list, new Map(list.map((group) => [group.key, group])));
    return groupIndices.get(list).get(key);
  }

  function resolveTrail() {
    let item;
    for (const [index, page] of trail.entries()) {
      switch (page.type) {
        case 'folder': item = foldersFor(preferences.kind).nodes.get(page.key); break;
        case 'artist': item = groupByKey(collection('artists'), page.key); break;
        case 'genre': item = groupByKey(collection('genres'), page.key); break;
        case 'show': item = groupByKey(collection('shows'), page.key); break;
        case 'book': item = groupByKey(collection('audiobooks'), page.key); break;
        case 'book-author': item = groupByKey(collection('book-authors'), page.key); break;
        case 'book-genre': item = groupByKey(collection('book-genres'), page.key); break;
        case 'album': item = groupByKey(item?.albums || (item === genreAlbums?.group && genreAlbums?.albums)
          || collection('albums'), page.key); break;
      }
      if (!item) return { missing: index };
      if (page.type === 'genre' && genreAlbums?.group !== item) {
        genreAlbums = { group: item, albums: newestAlbums(albumsOf(item.entries)) };
      }
    }
    return { item };
  }

  function updateFavoriteScreen(resetScroll, saved) {
    const starsStatus = appState === getState ? getComputerStarsStatus() : 'loaded';
    const unavailable = starsStatus !== 'loaded';
    retryStars.hidden = starsStatus !== 'error';
    results.hidden = unavailable;
    screen.update(
      favorites, snapshot, preferences.search, resetScroll, saved,
      appState().settings?.computerFavoritesOrder,
    );
    const message = starsStatus === 'error' ? 'Starred files could not be loaded.' : unavailable ? 'Loading starred files.' : screen.empty;
    if (summary.textContent !== message) summary.textContent = message;
  }

  function isTileView(kind, type) {
    return kind === 'music' && !trail.length && ['albums', 'artists', 'genres', 'folders'].includes(type);
  }

  // While searching, tiles pin in the rail only when it is docked, so docking
  // or undocking redraws the tiles with the right click action.
  function searchingTiles() {
    return Boolean(preferences.search.trim()) && isTileView(preferences.kind, preferences.music);
  }

  // How the A-Z index reads the shown list: the string each item sorts by,
  // how many items the whole view holds, and whether the shown order is
  // still alphabetical. Null for views in another order (Newest year,
  // Recently added, Longest, number columns, Z-A, detail pages, Favorites).
  function alphaPlan() {
    const kind = preferences.kind;
    const searching = Boolean(preferences.search.trim());
    switch (screenType) {
      case 'albums': {
        const label = [sortedTitle, sortedArtist][preferences.albumSort];
        return label ? { label, total: collection('albums').length } : null;
      }
      case 'songs':
      case 'videos': {
        const choice = preferences[screenType];
        const column = sortColumns[screenType][choice.column];
        if (!column || column.numeric || choice.descending) return null;
        return { label: columnSortName(column), total: (screenType === 'songs' ? music : videos).length };
      }
      case 'movies':
        return preferences.movieSort === 0 ? { label: sortedTitle, total: collection('movies').length } : null;
      case 'audiobooks': {
        const label = [sortedTitle, sortedAuthor][preferences.bookSort];
        return label ? { label, total: collection('audiobooks').length } : null;
      }
      // A search lists name matches first, then groups holding a matching song.
      case 'artists':
      case 'genres':
        return { label: sortedTitle, total: collection(screenType).length, ordered: !searching };
      case 'shows':
      case 'book-authors':
      case 'book-genres':
        return { label: sortedTitle, total: collection(screenType).length };
      case 'folders':
      case 'folder': {
        const folder = screenType === 'folder' ? mounted?.item : null;
        const total = folder ? folder.children?.size ?? 0
          : topFolders(foldersFor(kind), null, { isVideo: kind === 'videos', docked: tilesUsePanel }).length;
        return { label: folderSortName, total, ordered: !searching };
      }
      default:
        return null;
    }
  }

  // Shows, updates or removes the A-Z index for the current screen. The slot
  // beside the list stays while the view is alphabetical and big enough, so
  // typing a search never changes the list's width. Returns whether the slot
  // came or went.
  function syncAlpha() {
    const list = screen?.alphaList || screen;
    const plan = list?.viewport && list.scrollToIndex && list.listItems ? alphaPlan() : null;
    const slot = Boolean(plan && plan.total >= ALPHA_MIN_ITEMS);
    const changed = alphaSlot !== slot;
    alphaSlot = slot;
    if (slot) results.classList?.add?.('has-alpha-index');
    else results.classList?.remove?.('has-alpha-index');
    if (alpha && (!slot || alpha.viewport !== list.viewport)) {
      alpha.destroy();
      alpha = null;
    }
    if (!slot) return changed;
    const settings = { items: list.listItems(), getLabel: plan.label, enabled: plan.ordered !== false };
    if (alpha) alpha.update(settings);
    else {
      alpha = mountAlphaScrubber({
        ...geometry, container: results, viewport: list.viewport,
        scrollToIndex: list.scrollToIndex, topIndex: list.topIndex, ...settings,
      });
    }
    return changed;
  }

  // artChange: a folder rescan forgot some pictures; the screen refreshes
  // only the cards showing them (force rebuilds every card).
  function render(resetScroll = false, saved, force = false, artChange = null) {
    if (preferences.kind === 'playlist' && !computerSessionPlaylist(preferences.playlistId)) {
      const location = restorePlaylistReturn();
      if (saved == null) saved = location;
    }
    // Both layout passes need the same film, including when Back changes the folder view.
    const page = trail.at(-1);
    if (snapshot.loaded && page?.showcaseAnchor && resolvedFileView(preferences.kind, page.type, page.key) === 'showcase') {
      saved = { ...(saved ?? restore), filesAnchor: page.showcaseAnchor };
      delete page.showcaseAnchor;
    }
    railView = null;
    const location = saved ?? restore;
    renderScreen(resetScroll, saved, force, artChange);
    syncFileViewSwitch();
    const indexSlotChanged = syncAlpha();
    // Measure and dock the rail before a saved pin comes back, so it returns
    // straight into the docked column.
    const wasDocked = musicPanel.isDocked();
    musicPanel.setRail(railView, screen?.viewport);
    // A saved spot (a return to the tab) was placed while the grid still had
    // the full width; docking the rail (or the A-Z index taking its slot)
    // changes the column count, so place it again in the narrower grid or
    // the user lands rows above where they were.
    if ((musicPanel.isDocked() !== wasDocked || indexSlotChanged)
      && (searchingTiles() || (location && !resetScroll))) {
      railView = null;
      renderScreen(resetScroll, location ?? screenLocation(), force, artChange);
      syncFileViewSwitch();
      syncAlpha();
      musicPanel.setRail(railView, screen?.viewport);
    }
    settlePanel();
    syncSearchJumps();
  }

  function settlePanel() {
    const saved = panelView ? panelPins.get(panelView) : undefined;
    if (!saved) return;
    if (musicPanel.restore(panelView, saved) || musicPanel.hasDetails() || snapshot.loaded) {
      panelPins.delete(panelView);
    }
  }

  // Whether a page that cannot refresh single cards shows a forgotten picture.
  function pageArtTouched(type, item, artChange) {
    if (!artChange || !item) return false;
    const entries = (type === 'folder' || type === 'folders') && Array.isArray(item.entries) && item.end != null
      ? item.entries.slice(item.start, item.end) : entriesOfTrailItem(type, item);
    return entries.some((entry) => artChange.ids.has(entry?.id));
  }

  function sameFolderBreadcrumbs(a, b) {
    let x = a;
    let y = b;
    while (x && y) {
      if (x.key !== y.key || x.title !== y.title) return false;
      x = x.parent;
      y = y.parent;
    }
    return !x && !y;
  }

  function renderScreen(resetScroll, saved, force, artChange = null) {
    const prevType = screenType;
    const prevItemKey = mounted?.item?.key ?? null;
    const prevPlaylistId = activePlaylistId;
    const hadResultsFocus = !resetScroll && results.contains?.(doc.activeElement);
    const sameQuery = screenQuery === preferences.search;
    const sameKind = screenKind === preferences.kind;
    screenQuery = preferences.search;
    screenKind = preferences.kind;
    const confirmingRefusal = offlineMessageTimer != null;
    const liveRefresh = !resetScroll && sameKind && sameQuery
      ? { preserveAttempt: true, preserveFeedback: confirmingRefusal } : undefined;
    let availabilityRebuild = false;
    retryStars.hidden = true;
    results.hidden = false;
    summary.removeAttribute('title');
    if (source !== snapshot.items) {
      source = snapshot.items;
      sortedLists = new WeakMap();
      groupIndices = new WeakMap();
      genreAlbums = undefined;
      music = musicOf(source);
      videos = videosOf(source);
      audioBooks = audiobooksOf(source);
      prepareEntrySearch(source);
      unprobed = source.some((entry) => entry.probed === false);
      catalog = {};
    }
    if (savedFolders !== snapshot.folders) {
      savedFolders = snapshot.folders;
      const next = new Set(savedFolders.filter(({ available }) => available === false).map(({ id }) => id));
      if (next.size !== offlineFolders.size || [...next].some((id) => !offlineFolders.has(id))) {
        delete catalog.overview;
        delete catalog.overviewWithFolders;
        delete catalog.movieOverview;
        if (screenType !== 'favorites') {
          saved ??= screenLocation();
          // Defer teardown until we know whether this is still the same view.
          availabilityRebuild = true;
        }
      }
      offlineFolders = next;
      delete catalog.musicFolders;
      delete catalog.videoFolders;
      delete catalog.bookFolders;
    }
    syncFrame();
    if (content.hidden) {
      musicPanel.close(false);
      panelView = null;
      resetScreen(null);
      if (snapshot.loaded) {
        clearTrail();
        restore = undefined;
      }
      return;
    }
    if (trail.length && !snapshot.loaded) return;
    saved ??= restore;
    restore = undefined;
    if (preferences.kind === 'playlist') {
      const playlist = computerSessionPlaylist(preferences.playlistId);
      panelView = null;
      railView = null;
      searchJumps.hidden = true;
      if (!playlist) {
        summary.textContent = '';
        resetScreen(null);
        return;
      }
      const playlistEntries = resolveComputerPlaylistEntries(playlist, snapshot.items || []);
      const previousOrder = availabilityRebuild && prevPlaylistId === playlist.id ? screen?.renderedOrder?.() : undefined;
      if (screenType !== 'playlist' || availabilityRebuild) {
        resetScreen('playlist', prevPlaylistId === playlist.id ? liveRefresh : undefined);
      } else if (activePlaylistId !== playlist.id || !liveRefresh) {
        invalidatePlayFeedback();
      }
      activePlaylistId = playlist.id;
      if (!screen) screen = mountComputerPlaylist(results, { ...playlistHandlers(), previousOrder });
      summary.textContent = playlistEntries.length ? '' : 'This playlist is empty. Drop songs here or use Add to playlist.';
      screen.update(playlist, playlistEntries, !resetScroll ? saved : undefined);
      return;
    }
    const { item, missing: missingIndex } = resolveTrail();
    if (missingIndex != null) {
      resetScreen(null);
      goBack(missingIndex);
      return;
    }
    const kind = preferences.kind;
    const type = trail.at(-1)?.type || (kind === 'music' ? preferences.music : kind === 'videos' ? preferences.video
      : kind === 'audiobooks' ? bookViewTypes[preferences.audiobook] || kind : kind);
    const query = preferences.search;
    // The docked rail stays while searching, so a pinned tile and the grid
    // width both survive typing. The narrow sheet keeps the search pages
    // (open a tile, Back returns to the results).
    const tileView = isTileView(kind, type);
    const usePanel = tileView && (!query.trim() || musicPanel.isDocked());
    if (!usePanel) {
      stashPanel();
      musicPanel.close(false);
    }
    panelView = usePanel ? type : null;
    railView = tileView ? type : kind === 'videos' && type === 'movies' && !trail.length ? 'movies' : null;
    const sameView = sameKind && type === prevType && (item?.key ?? null) === prevItemKey && tilesUsePanel === usePanel;
    const restorePageFocus = saved?.restorePageFocus || (sameView && hadResultsFocus);
    const preserve = sameView ? liveRefresh : undefined;
    if (availabilityRebuild || !sameKind || screenType !== type || tilesUsePanel !== usePanel) resetScreen(type, preserve);
    else if (!preserve) invalidatePlayFeedback();
    tilesUsePanel = usePanel;
    if (!trail.some(({ type }) => type === 'genre')) genreAlbums = undefined;
    const options = {
      onBack: back, open, play: playFrom, loadImage, currentId, technical,
      windowOptions: geometry, query, empty: emptyMessage, offline, onOffline, missing, onMissing,
      onNavigate: invalidatePlayFeedback,
      fileView: resolvedFileView(kind, type, item),
      appState, folderDisplayName,
      onAddToPlaylist: movie => addToLatestPlaylist(collectionDragPayload(movie)),
      tileActions: usePanel ? musicPanel.tileActions(type) : undefined,
    };

    if (type === 'favorites') {
      if (!screen) {
        screen = mountComputerFavorites(results, {
          ...options, saved, selectionBar, onEmptyFocus: () => (preferences.search.trim() ? search : favoritesChip).focus(),
          onReorder: persistFavoritesOrder,
          readPayload: droppedPayload,
          onDrop: receiveFavoritesDrop,
        });
        void library.refreshAvailability?.();
      }
      updateFavoriteScreen(resetScroll, saved);
      return;
    }

    if (type === 'albums') {
      const choice = albumSorts[preferences.albumSort];
      const entries = filteredList(collection(type), choice, (album) => album[choice[1]], choice[2], true).entries;
      if (!screen) {
        screen = mountAlbumGrid(results, {
          ...options,
          onOpen(album, index) {
            open('album', album.key, { key: album.key, top: screen.viewport.scrollTop, index });
          },
          ...options.tileActions,
        });
      }
      if (force || screen.entries !== entries || saved || artChange) {
        // A live scan keeps the row the user is looking at in place, and
        // unchanged cards stay mounted unless every picture must reload.
        const reuse = !force;
        const anchor = !resetScroll && !saved && screen.entries ? screen.captureAnchor?.() : null;
        screen.update(entries, resetScroll ? 0 : saved?.top, saved || anchor, { reuse });
        screen.entries = entries;
      }
      summary.textContent = entries.length ? '' : emptyMessage('albums');
      return;
    }

    if (type === 'showcase' || (type === 'videos' && options.fileView === 'showcase')) {
      const movies = type === 'showcase' ? collection('movies')
        : catalog.showcaseVideos ||= videos.map(entry => showcaseMovie(entry, preferences.videoTitles));
      const entries = filteredList(movies, movieSorts[0], movie => movie.title, false, false, movie => movie.entry).entries;
      screen ||= mountFilmShowcase(results, options);
      if (screen.entries !== entries || force || artChange || saved || resetScroll) {
        screen.entries = entries;
        screen.update(entries, saved, { reset: resetScroll, restoreFocus: restorePageFocus });
      }
      summary.textContent = '';
      return;
    }

    if (type === 'songs' || type === 'videos') {
      const columns = type === 'songs' ? SONG_COLUMNS : videoTableColumns;
      const choice = preferences[type];
      const column = sortColumns[type][choice.column];
      const list = filteredList(type === 'songs' ? music : videos, choice, column.sortKey || column.key, column.numeric);
      const { entries } = list;
      const useThumbnails = isThumbnailFileView(options.fileView);
      const playQueue = (index, _entry, opts, target) => playFrom(
        screen.entries,
        index,
        opts,
        preferences.search.trim()
          ? { kind: 'search', key: `search:${type}:${preferences.search}`, label: 'Search' }
          : type === 'songs' ? { kind: 'all', key: 'all', label: 'All songs' }
            : { kind: 'videos', key: 'videos', label: 'All videos' },
        target,
      );
      if (!screen) {
        screen = useThumbnails
          ? mountComputerFileGrid(results, {
            ...options,
            sortHost: toolbar, sortBefore: fileViewSwitch,
            label: type === 'songs' ? 'Songs' : 'Videos',
            viewMode: options.fileView,
            isVideo: type === 'videos',
            videoTitleSource: type === 'videos' ? videoTitleOf : undefined,
            sortColumns: sortColumns[type],
            onSort(index, descending) {
              if (index == null) return;
              preferences[type] = { column: index, descending: Boolean(descending) };
              render(true);
            },
            onPlay: playQueue,
          })
          : mountComputerTable(results, {
            ...options, columns, layout: type, label: type === 'songs' ? 'Songs' : 'Videos',
            onSort(index) {
              const previousSort = preferences[type];
              preferences[type] = { column: index, descending: index === previousSort.column && !previousSort.descending };
              render(true);
            },
            onPlay: playQueue,
          });
      }
      const noun = entries.length === 1 ? (type === 'songs' ? 'song' : 'video') : type;
      const total = `${count(entries.length)} ${noun}`;
      summary.textContent = entries.length
        ? [total, totalLengthText(list, true)].filter(Boolean).join(' \u00b7 ')
        : emptyMessage(type);
      const tooltip = durationTooltip(list);
      if (tooltip) summary.title = tooltip;
      if (force || artChange || screen.entries !== entries || screen.technical !== technicalDetails) {
        screen.entries = entries;
        screen.technical = technicalDetails;
        screen.update(entries, choice, resetScroll ? 0 : saved?.top,
          saved && (saved.key != null || saved.anchorKey != null) ? saved : null);
      }
      return;
    }

    if (type === 'movies') {
      const choice = movieSorts[preferences.movieSort];
      const entries = filteredList(collection(type), choice, (movie) => movie[choice[1]] ?? movie.entry[choice[1]],
        choice[2], false, (movie) => movie.entry).entries;
      screen ||= mountMovies(results, {
        ...options, overview: movieOverview,
      });
      if (force || screen.entries !== entries || screen.technical !== technicalDetails || artChange || saved) {
        // Unchanged movie cards stay mounted unless every picture must reload.
        const reuse = !force && !resetScroll && !saved && screen.technical === technicalDetails;
        screen.entries = entries;
        screen.technical = technicalDetails;
        screen.update(entries, resetScroll ? 0 : saved?.top, saved, { reuse, force, restoreFocus: restorePageFocus });
      }
      summary.textContent = screen.empty;
      return;
    }

    const data = type === 'folders' || type === 'folder' ? foldersFor(kind)
      : type === 'audiobooks' && !item ? sortedBooks() : item || collection(type);
    const detailTechnical = kind === 'videos' && technicalDetails;
    const sameMountedItem = mounted?.item === item
      || (type === 'folder' && mounted?.item && item && sameFolderBreadcrumbs(mounted.item, item));
    if (!force && !saved && sameMountedItem && mounted?.technical === detailTechnical
        && mounted.fileView === options.fileView) {
      if (mounted.data === data && mounted.item === item) {
        if (mounted.query === query) {
          if (!artChange) return;
          // Same cards, some pictures forgotten: the grid rebuilds only those
          // cards and every other <img> stays as it is.
          if (screen?.updateData) {
            screen.updateData(data, query, resetScroll ? { top: 0 } : screen.captureAnchor?.(), {
              reuse: true, ...(type === 'folder' ? { folder: item } : null),
            });
            return;
          }
          if (!pageArtTouched(type, item, artChange)) return;
          // This page shows a forgotten picture: build it again below.
        } else if (screen.updateQuery) {
          mounted.query = query;
          screen.updateQuery(query, resetScroll ? { top: 0 } : undefined);
          summary.textContent = screen.empty || '';
          return;
        }
      } else if (screen?.updateData) {
        const anchor = !resetScroll ? screen.captureAnchor?.() : null;
        mounted.data = data;
        mounted.item = item;
        mounted.query = query;
        screen.updateData(data, query, resetScroll ? { top: 0 } : anchor, {
          reuse: true, ...(type === 'folder' ? { folder: item } : null),
        });
        summary.textContent = screen.empty || '';
        return;
      }
    }
    const location = saved || (!resetScroll && screenLocation());
    resetScreen(type, preserve);
    mounted = { data, item, query, technical: detailTechnical, fileView: options.fileView };
    options.saved = location;
    options.restorePageFocus = restorePageFocus;

    switch (type) {
      case 'album':
        screen = mountAlbumPage(results, item, {
          ...options, mountFileGrid: mountComputerFileGrid,
          restoreFocus: location && (location.key != null || location.anchorKey != null) ? location : undefined,
          scrollTop: location?.top,
          onPlay: (index, opts, entries, target) => playFrom(entries, index, opts, {
            kind: 'album', key: `album:${item.key}`, label: `Album: ${item.title}`,
          }, target),
        });
        break;
      case 'artist':
      case 'genre':
        screen = mountMusicCollection(results, item, item.albums || genreAlbums.albums, { ...options, type });
        break;
      case 'show':
        screen = mountShowPage(results, item, { ...options, videoTitleSource: videoTitleOf });
        break;
      case 'book':
        screen = mountBookPage(results, item, {
          ...options, playbackPosition, seekTo,
          isPlaying: () => appState().isPlaying === true,
          playBook: (book, index, opts, target) => {
            index ??= bookResumeIndex(book);
            if (index < 0) {
              showPlayError('The saved file is gone. Choose a file to play.');
              return false;
            }
            return playFrom(book.entries, index, { ...bookPlaybackOptions(book), ...opts }, undefined, target);
          },
        });
        break;
      case 'book-author':
      case 'book-genre':
        screen = mountBookGroupPage(results, item, { ...options, type });
        break;
      case 'folders':
      case 'folder':
        screen = mountFolderBrowser(results, data, item, {
          folderLayout: preferences.folderLayout,
          onFolderLayoutChange(next) {
            preferences.folderLayout = normalizeComputerFolderLayout(next);
            if (appState === getState) saveSettings({ computerFolderLayout: preferences.folderLayout });
            syncAlpha();
          },
          ...options, kind, goToFolder, searchHits, videoTitleSource: kind === 'videos' ? videoTitleOf : undefined,
          play: kind === 'audiobooks' ? playBookFolder : options.play,
          openBook: kind === 'audiobooks' ? (entry, origin) => open('book', computerBookKey(entry), origin) : undefined,
          onRenameFolder: (folderKey, name) => setComputerFolderName(folderKey, name),
        });
        break;
      default: {
        // Artists and Genres: a matching name first, then any holding a matching song.
        screen = type === 'genres' && !usePanel
          ? mountGenres(results, searchGroups(data, query, searchHits(query)), options)
          : mountGroupCards(results, type, data, { ...options, searchHits });
      }
    }
    if (restorePageFocus && !results.contains?.(doc.activeElement)) {
      screen.focus?.(0);
    }
    summary.textContent = screen.empty || '';
  }

  function emptyMessage(type) {
    if (type === 'albums' && !trail.length && !snapshot.items.length && !preferences.search.trim()) {
      return snapshot.status?.scanning ? '' : 'No music or videos were found in your folders.';
    }
    return preferences.search.trim() ? `No matching ${type}.` : `No ${type} found.`;
  }

  const unsubscribeLibrary = library.subscribeComputerLibrary((next) => {
    if (next.moved !== snapshot.moved) {
      favorites = (appState().favorites || []).filter(isLocalFileFavorite);
      favoriteIds = null;
    }
    const previous = snapshot;
    snapshot = next;
    if (next.loaded && next.folders !== panelFolders) {
      panelFolders = next.folders;
      folderPanel.setFolders(next.folders);
    }
    // A folder rescan names the pictures it forgot (artChange); only a full
    // purge (Rescan all, a new library) reloads every card on screen.
    const artChange = next.artChange !== previous.artChange ? next.artChange : null;
    const artChanged = !artChange && next.artGeneration !== previous.artGeneration;
    const missingUpdated = next.missingFiles !== previous.missingFiles;
    if (artChanged || artChange || next.items !== previous.items || next.folders !== previous.folders
        || next.loaded !== previous.loaded || missingUpdated
        || (screenType === 'favorites' && (next.revision !== previous.revision || next.moved !== previous.moved))) {
      // Probing a track also publishes a fresh Set. Keep cached artwork and
      // mounted controls when the missing IDs haven't actually changed.
      const missingChanged = missingUpdated && (next.missingFiles?.size !== previous.missingFiles?.size
        || [...next.missingFiles].some(id => !previous.missingFiles.has(id)));
      render(false, undefined, artChanged || missingChanged, artChange);
      musicPanel.refresh(artChanged || missingChanged || next.folders !== previous.folders);
      if (next.loaded && !next.folders.length) {
        panelPins.clear();
        panelPlaces.clear();
      }
      finishPendingLocate();
    } else syncFrame();
  });
  const unsubscribePlaying = onState('current-item', () => {
    screen?.markPlaying?.();
    musicPanel.markPlaying();
    syncShuffleHighlights();
  });
  const unsubscribePlayingState = onState('playing-change', () => {
    screen?.markPlaying?.();
  });
  const unsubscribeShuffle = onComputerShuffleChange(syncShuffleHighlights);
  function refreshFavorites() {
    favoriteIds = null;
    favorites = (appState().favorites || []).filter(isLocalFileFavorite);
    if (content.hidden !== !showBrowser()) render();
    else {
      syncFavoriteChip();
      if (screenType === 'favorites') {
        shuffleAll.hidden = !shuffleSource().some(shufflable);
    syncShuffleAll();
        updateFavoriteScreen();
      }
    }
    screen?.markFavorites?.();
    musicPanel.markFavorites();
  }
  const unsubscribeFavorites = onState('favorites-change', refreshFavorites);
  const unsubscribeStarStatus = onState('computer-stars-status', () => {
    syncFavoriteChip();
    if (screenType === 'favorites') updateFavoriteScreen();
  });
  const unsubscribeStarOrder = onState('computer-stars-order', refreshFavorites);
  const unsubscribeSettings = onState('settings-change', (_settings, keys) => {
    if (!keys || keys.includes('nowPlayingWikipedia') || keys.includes('wikipedia')) screen?.syncLookups?.();
    if (!keys || keys.includes('computerFileView')) {
      const next = _settings?.computerFileView;
      if (next !== preferences.fileView && fileViews.some(([mode]) => mode === next)) {
        const current = effectiveFileView();
        preferences.fileView = next;
        if (supportsFileView()) transitionFileView(current, resolvedFileView());
      }
    }
    if (!keys || keys.includes('computerFolderLayout')) {
      const next = normalizeComputerFolderLayout(_settings?.computerFolderLayout);
      if (next !== preferences.folderLayout) {
        preferences.folderLayout = next;
        screen?.setFolderLayout?.(next);
        syncAlpha();
      }
    }
    if (!keys || keys.includes('computerFoldersExpandLock')) syncExpandLockButton();
    if (!keys || keys.includes('computerSessionPlaylists')) syncLockedComputerPlaylists(appState().settings?.computerSessionPlaylists);
    if ((!keys || keys.includes('computerFavoritesOrder')) && screenType === 'favorites') {
      updateFavoriteScreen(false, screenLocation());
    }
    const titles = videoTitleSource(appState().settings);
    if (titles !== preferences.videoTitles) setVideoTitles(titles);
    lockButton.hidden = !hasComputerMediaLock(appState().settings);
    if (isComputerMediaLocked(appState().settings)) {
      destroy();
      renderComputer(host, deps);
      return;
    }
    if (technicalDetails === technical()) return;
    technicalDetails = technical();
    if (preferences.kind === 'videos' || preferences.kind === 'favorites') render(false, undefined, true);
  });
  const unsubscribeLock = onState(COMPUTER_LOCK_EVENT, () => {
    if (controller.signal.aborted) return;
    lockButton.hidden = !hasComputerMediaLock(appState().settings);
    if (isComputerMediaLocked(appState().settings)) {
      destroy();
      renderComputer(host, deps);
    }
  });
  const unsubscribeFolderNames = onComputerFolderNamesChange(() => {
    delete catalog.musicFolders;
    delete catalog.videoFolders;
    delete catalog.bookFolders;
    folderPanel.refreshNames?.();
    render();
    musicPanel.refresh(true);
  });
  const unsubscribeFolderViews = onComputerFolderViewsChange(() => {
    if (!savingFolderView && screenType === 'folder') transitionFileView(effectiveFileView(), resolvedFileView());
  }, win);
  const unsubscribePlaylists = subscribeComputerSessionPlaylists(() => {
    if (controller.signal.aborted) return;
    if (preferences.kind === 'playlist') render();
    else syncPlaylistPills();
  });
  const unsubscribeLocate = onState('computer-locate-playing', locatePlaying);
  const unsubscribeMode = onState('mode-change', (mode) => {
    if (mode !== 'computer') unmount?.();
  });
  const destroy = () => {
    if (controller.signal.aborted) return;
    // A return to the tab puts every row back exactly where it was, the
    // pinned tile included, rather than nudging that tile into full view.
    captureSectionScroll();
    const location = screenLocation(musicPanel.selectedKey());
    stashPanel();
    lastView.set(host, {
      trail,
      location: (location?.anchorKey != null ? { ...location, anchorExact: true } : location) || restore,
      panels: [...panelPins],
      railOwned: musicPanel.isOwned(),
      playlistReturn,
    });
    controller.abort();
    playlistWriter.onError = null;
    if (jumpTimer !== null) clearTimeout(jumpTimer);
    jumpTimer = null;
    if (availabilityTimer !== null) stopAvailabilityInterval(availabilityTimer);
    availabilityTimer = null;
    if (statusTimer != null) clearTimeout(statusTimer);
    doc.removeEventListener?.('keydown', onDocKeydown);
    win?.removeEventListener?.('keydown', cancelDrag, { capture: true });
    doc.removeEventListener?.('dragend', finishDrag, { capture: true });
    doc.removeEventListener?.('dragleave', leaveDrag, { capture: true });
    doc.removeEventListener?.('drop', captureDrop, { capture: true });
    doc.removeEventListener?.('pointermove', afterDrag);
    win?.removeEventListener?.('blur', finishDrag);
    finishDrag();
    unbindSelection();
    unsubscribePlaylists();
    doc.removeEventListener?.('pointerdown', onDocPointerDown, { capture: true });
    doc.removeEventListener?.('visibilitychange', onDocVisibilityChange);
    win?.removeEventListener?.('resize', placeFolders);
    win?.removeEventListener?.('mouseup', onWinMouseUp);
    win?.removeEventListener?.('focus', onWinFocus);
    syncFoldersObserver(false);
    unsubscribeMode();
    unsubscribeLocate();
    unsubscribeFolderNames();
    unsubscribeFolderViews();
    unsubscribeSettings();
    unsubscribeLock();
    unsubscribeShuffle();
    unsubscribePlayingState();
    unsubscribePlaying();
    unsubscribeFavorites();
    unsubscribeStarOrder();
    unsubscribeStarStatus();
    unsubscribeLibrary();
    library.closeComputerLibrary({ keepActiveScan: true });
    folderPanel.destroy();
    musicPanel.destroy();
    resetScreen(null);
    root.remove();
    unmount = null;
  };

  unmount = destroy;
  // A file's own page: its folder (videos, clips), its book, or its album.
  function showEntry(entry, locatingEntry = false) {
    if (entry.kind === 'video' || isAudioSnippet(entry)) {
      preferences.kind = entry.kind === 'video' ? 'videos' : 'music';
      const keys = computerFolderKeys(entry);
      for (const key of keys.slice(0, -1)) {
        trail.push({ type: 'folder', key, query: preferences.search });
        setSearch('');
      }
      open('folder', keys.at(-1));
    } else if (isAudiobook(entry)) {
      preferences.kind = 'audiobooks';
      open('book', computerBookKey(entry));
    } else {
      preferences.kind = 'music';
      open('album', computerAlbumKey(entry));
    }
    if (locatingEntry) screen?.revealEntry?.(entry.id);
  }

  // Issue #6, the player bar's Show in Computer: the playing file in the
  // Music view the user browses with, its tile in view and pinned in the
  // songs panel with the playing row showing. A video, clip or audiobook opens
  // its folder or book page. Nothing else ever moves the panel to it.
  function locatePlaying() {
    const id = currentId();
    if (typeof id !== 'string' || !id.startsWith('computer:')) return;
    if (!snapshot.loaded) {
      pendingLocate = id;
      return;
    }
    catalog.itemById ||= new Map(snapshot.items.map((item) => [item.id, item]));
    const playing = catalog.itemById.get(id.slice('computer:'.length));
    if (!playing) return;
    captureSectionScroll();
    musicPanel.stopFollowing();
    closeFolders(false);
    if (preferences.kind === 'playlist') {
      playlistReturn = null;
      preferences.playlistId = '';
    }
    clearTrail();
    setSearch('');
    if (playing.kind === 'video' || isAudioSnippet(playing) || isAudiobook(playing)) {
      showEntry(playing, true);
      return;
    }
    preferences.kind = 'music';
    const view = preferences.music;
    const type = { albums: 'album', artists: 'artist', genres: 'genre', folders: 'folder' }[view];
    if (type) panelPins.delete(view);
    render();
    if (!type) {
      screen?.revealEntry?.(playing.id);
      return;
    }
    let tile = null;
    let path = [];
    if (type === 'folder') {
      const keys = computerFolderKeys(playing);
      const listed = new Set((screen?.listItems?.() || []).map((item) => item.key));
      const at = keys.findLastIndex((key) => listed.has(key));
      tile = at < 0 ? null : foldersFor('music').nodes.get(keys[at]);
      path = keys.slice(at + 1);
    } else if (type === 'album') tile = groupByKey(collection('albums'), computerAlbumKey(playing));
    else tile = collection(view).find((group) => group.entries.includes(playing)) || null;
    if (!tile) {
      showEntry(playing, true);
      return;
    }
    musicPanel.locate(type, tile, path, playing.id);
    screen?.revealTile?.(tile.key);
  }

  function finishPendingLocate() {
    if (!pendingLocate || !snapshot.loaded) return;
    const id = pendingLocate;
    pendingLocate = false;
    if (id === currentId()) locatePlaying();
  }

  library.openComputerLibrary();
  if (snapshot.loaded && preferences.kind !== 'favorites') void library.refreshAvailability?.();
  if (droppedPlaylist) showDroppedPlaylist(droppedPlaylist, skipped);
  else if (entry) showEntry(entry);
  else render();
  finishPendingLocate();
  if (appState === getState) void loadComputerStars();
  return destroy;
}
