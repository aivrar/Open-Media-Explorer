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

  // Opening or closing moves the tiles. Use the native click count from the
  // second press even when the browser now sees a different element there.
  layout.addEventListener('mousedown', (event) => {
    secondPress = Boolean(pointerPlayback) && event.button === 0 && event.detail === 2;
    if (!secondPress) pointerPlayback = null;
  }, true);
  layout.addEventListener('click', (event) => {
    if (!secondPress || !pointerPlayback || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    const playFirst = pointerPlayback;
    pointerPlayback = null;
    playFirst();
  }, true);
  layout.addEventListener('dblclick', (event) => {
    if (secondPress) event.stopPropagation();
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

  function close(restoreFocus = true) {
    if (!restoreFocus) pointerPlayback = null;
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
    const toggles = !selection || selection.key === next.key;
    pointerPlayback = toggles && type !== 'genre' && event?.detail === 1 ? () => playTile(type, next) : null;
    if (selection?.key === next.key) {
      close();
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
    markPlaying: () => details?.markPlaying(),
    markFavorites: () => details?.markFavorites(),
    tileActions(view) {
      const type = tileTypes[view];
      return {
        controls: panel.id,
        expanded: (tile) => selection?.key === tile.key,
        onOpen: (tile, index, event) => open(type, tile, index, event),
        onPlay: type === 'genre' ? undefined : (tile) => playTile(type, tile),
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
