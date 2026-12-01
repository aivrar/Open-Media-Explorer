import { albumsOf, newestAlbums } from '../lib/computer-catalog.js';
import { mountAlbumPage, TWO_CARD_COLUMNS_WIDTH } from './computer-albums.js';
import { folderPlaybackEntries, mountFolderSongs, mountGroupedSongs } from './computer-browse.js';

const PANEL_WIDTH = 390;
const PANEL_GAP = 12;
const tileTypes = { albums: 'album', artists: 'artist', genres: 'genre', folders: 'folder' };

export function mountComputerMusicPanel(layout, {
  find, getScreen, play, loadImage, currentId, technical, offline, onOffline, windowOptions,
}) {
  const { doc, win, ResizeObserver = win?.ResizeObserver } = windowOptions;
  const panel = doc.createElement('section');
  panel.id = 'computer-music-panel';
  panel.className = 'computer-music-panel';
  panel.setAttribute('role', 'region');
  panel.style.width = `${PANEL_WIDTH}px`;
  panel.hidden = true;
  layout.style.columnGap = `${PANEL_GAP}px`;
  layout.append(panel);

  function button(text, action) {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = 'btn';
    node.textContent = text;
    node.addEventListener('click', action);
    return node;
  }

  const header = doc.createElement('div');
  header.className = 'computer-music-panel-header';
  const closeButton = button('Close', () => close());
  const backButton = button('\u2190', back);
  header.append(backButton, closeButton);
  panel.append(header);

  let selection;
  let item;
  let details;
  let observer;
  let resizeListener;
  const parents = [];
  let pointerPlayback;
  let secondPress = false;
  let suppressNextDblclick = false;
  let lastToggle = null; // { at, x, y } from a click that opened/closed the panel
  const DOUBLE_CLICK_MS = 500;
  const DOUBLE_CLICK_RADIUS_PX = 14;
  const nowMs = () => (win?.performance || performance).now();

  function isTilePlaying(type, next) {
    const activeId = currentId?.();
    if (!activeId || !next) return false;
    const rawId = activeId.startsWith('computer:') ? activeId.slice('computer:'.length) : activeId;
    const matches = (entry) => entry && (entry.id === rawId || entry.id === activeId);
    if (type === 'album') return Boolean(next.tracks?.some(matches));
    if (type === 'artist') return Boolean(next.songs?.some(matches));
    if (type === 'genre') return Boolean(next.entries?.some(matches));
    if (type === 'folder') {
      if (next.entries?.some(matches)) return true;
      return folderPlaybackEntries(next).some(matches);
    }
    return false;
  }

  function isFollowUpPress(event) {
    if (!lastToggle || event.button !== 0) return false;
    if (event.detail === 2) return true;
    const elapsed = nowMs() - lastToggle.at;
    if (elapsed > DOUBLE_CLICK_MS) return false;
    const dx = Number(event.clientX) - lastToggle.x;
    const dy = Number(event.clientY) - lastToggle.y;
    return Number.isFinite(dx) && Number.isFinite(dy)
      && (dx * dx + dy * dy) <= DOUBLE_CLICK_RADIUS_PX * DOUBLE_CLICK_RADIUS_PX;
  }

  // Opening or closing moves the tiles under the pointer. Catch the second
  // press by native click count OR by short time + same spot (in case a newly
  // shifted tile under the cursor resets event.detail to 1) so a double-click
  // never accidentally selects whichever neighbor slid underneath.
  layout.addEventListener('mousedown', (event) => {
    secondPress = isFollowUpPress(event);
    suppressNextDblclick = false;
    if (!secondPress) {
      pointerPlayback = null;
      lastToggle = null;
    }
  }, true);
  layout.addEventListener('click', (event) => {
    if (!secondPress || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    const playFirst = pointerPlayback;
    pointerPlayback = null;
    lastToggle = null;
    secondPress = false;
    suppressNextDblclick = true;
    playFirst?.();
  }, true);
  layout.addEventListener('dblclick', (event) => {
    if (secondPress || suppressNextDblclick) {
      event.stopPropagation();
      suppressNextDblclick = false;
    }
  }, true);

  function resize() {
    const grid = getScreen()?.viewport;
    const gutter = (grid?.offsetWidth - grid?.clientWidth) || 0;
    layout.classList.toggle('is-music-panel-overlay', layout.clientWidth < PANEL_WIDTH + PANEL_GAP + TWO_CARD_COLUMNS_WIDTH + gutter);
  }

  function watchSize() {
    resize();
    if (ResizeObserver) {
      observer = new ResizeObserver(resize);
      observer.observe(layout);
    } else if (win) {
      resizeListener = new AbortController();
      win.addEventListener('resize', resize, { signal: resizeListener.signal });
    }
  }

  function show(next, saved) {
    details?.destroy();
    item = next;
    panel.setAttribute('aria-label', `Songs in ${item.title}`);
    backButton.hidden = !parents.length;
    if (item.parent && parents.length) backButton.setAttribute('aria-label', `Back to ${item.parent.title}`);
    const options = { loadImage, play, currentId, technical, offline, onOffline, windowOptions, saved };
    const { type } = selection;
    if (type === 'album') {
      details = mountAlbumPage(panel, item, {
        ...options, onPlay: (index, opts) => play(item.tracks, index, opts),
        scrollTop: saved?.top, restoreFocus: saved?.key == null ? undefined : saved,
      });
    } else if (type === 'folder') {
      details = mountFolderSongs(panel, item, {
        ...options, openFolder(child, location) {
          parents.push({ ...location, panelTop: panel.scrollTop });
          show(child);
          backButton.focus({ preventScroll: true });
        },
      });
    } else {
      const albums = type === 'genre' ? newestAlbums(albumsOf(item.entries)) : undefined;
      details = mountGroupedSongs(panel, type, item, albums, options);
    }
    panel.scrollTop = saved?.panelTop ?? 0;
  }

  function back() {
    if (!parents.length || !item.parent) return;
    show(item.parent, parents.pop());
  }

  function close(restoreFocus = true, preservePointer = false) {
    if (!preservePointer) {
      pointerPlayback = null;
      lastToggle = null;
      secondPress = false;
      suppressNextDblclick = false;
    }
    if (!selection) return;
    const { key, index } = selection;
    selection = item = null;
    parents.length = 0;
    observer?.disconnect();
    observer = null;
    resizeListener?.abort();
    resizeListener = null;
    details?.destroy();
    details = null;
    panel.hidden = true;
    layout.classList.remove('has-music-panel', 'is-music-panel-overlay');
    const screen = getScreen();
    screen?.markSelection?.();
    if (restoreFocus) screen?.focusTile?.(key, index);
  }

  function open(type, next, index, event) {
    const alreadyOpen = selection?.key === next.key;
    const playingNow = isTilePlaying(type, next);
    if (alreadyOpen && playingNow) {
      pointerPlayback = null;
      lastToggle = null;
      secondPress = false;
      return;
    }
    const toggles = !selection || alreadyOpen;
    const isPointerClick = Boolean(event && event.detail === 1);
    pointerPlayback = toggles && type !== 'genre' && isPointerClick && !playingNow
      ? () => playTile(type, next)
      : null;
    lastToggle = toggles && isPointerClick
      ? { at: nowMs(), x: Number(event.clientX) || 0, y: Number(event.clientY) || 0 }
      : null;
    if (alreadyOpen) {
      close(true, true);
      return;
    }
    const screen = getScreen();
    const restoreAnchor = screen?.anchorTile(index);
    const first = !selection;
    selection = { type, key: next.key, index };
    parents.length = 0;
    if (first) {
      watchSize();
      panel.hidden = false;
      layout.classList.add('has-music-panel');
    }
    show(next);
    restoreAnchor?.();
    screen?.markSelection();
    closeButton.focus({ preventScroll: true });
  }

  function playTile(type, next) {
    const entries = type === 'album' ? next.tracks : type === 'artist' ? next.songs : folderPlaybackEntries(next);
    if (entries.length) play(entries, 0);
  }

  return {
    close,
    hasDetails: () => Boolean(selection),
    selectedKey: () => selection?.key ?? null,
    markPlaying: () => details?.markPlaying(),
    markFavorites: () => details?.markFavorites(),
    tileActions(view) {
      const type = tileTypes[view];
      return {
        controls: panel.id,
        expanded: (tile) => selection?.key === tile.key,
        onOpen: (tile, index, event) => open(type, tile, index, event),
        onPlay: type === 'genre' ? undefined : (tile) => {
          if (selection?.key === tile.key && isTilePlaying(type, tile)) return;
          playTile(type, tile);
        },
      };
    },
    refresh(force) {
      if (!selection) return;
      const { type, key } = selection;
      const selected = find(type, key);
      const focus = panel.contains(doc.activeElement);
      if (!selected) {
        close(focus);
        return;
      }
      const next = item.key === key ? selected : find(type, item.key);
      if (next === item && !force) return;
      if (!next) parents.length = 0;
      const location = details.focusedRow() || { top: details.viewport.scrollTop };
      show(next || selected, next && { ...location, panelTop: panel.scrollTop });
      if (focus && !panel.contains(doc.activeElement)) closeButton.focus({ preventScroll: true });
    },
  };
}
