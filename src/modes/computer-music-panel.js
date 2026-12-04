import { albumsOf, newestAlbums } from '../lib/computer-catalog.js';
import { mountAlbumPage } from './computer-albums.js';
import { folderPlaybackEntries, mountFolderSongs, mountGroupedSongs } from './computer-browse.js';

// The panel floats over the bottom of the results area, so opening, swapping
// or closing it never changes the tile grid's width, columns or tiles. Below
// this layout width it stretches to nearly the full width of the results.
export const MUSIC_PANEL_COMPACT_WIDTH = 640;
const tileTypes = { albums: 'album', artists: 'artist', genres: 'genre', folders: 'folder' };

export function mountComputerMusicPanel(layout, {
  find, getScreen, play, loadImage, currentId, technical, offline, onOffline, windowOptions,
}) {
  const { doc, win, ResizeObserver = win?.ResizeObserver } = windowOptions;
  const panel = doc.createElement('section');
  panel.id = 'computer-music-panel';
  panel.className = 'computer-music-panel';
  panel.setAttribute('role', 'region');
  panel.hidden = true;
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

  // A double-click on a tile opens the panel on the first press and plays on
  // the second. Catch the second press by native click count OR by short time
  // + same spot (in case event.detail resets to 1) so a double-click never
  // closes the panel again or opens whatever sits under the pointer.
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
    layout.classList.toggle('is-music-panel-compact', layout.clientWidth < MUSIC_PANEL_COMPACT_WIDTH);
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

  function findHero(root) {
    const found = typeof root.querySelector === 'function' ? root.querySelector('.computer-album-hero') : null;
    if (found) return found;
    const stack = [...(root.children || [])];
    while (stack.length) {
      const node = stack.shift();
      if (node.classList?.contains('computer-album-hero')
        || (typeof node.className === 'string' && node.className.split(/\s+/).includes('computer-album-hero'))) {
        return node;
      }
      if (node.children?.length) stack.push(...node.children);
    }
    return null;
  }

  function show(next, saved) {
    const focusedHeaderControl = doc.activeElement === backButton
      ? backButton
      : doc.activeElement === closeButton
        ? closeButton
        : null;
    panel.append(header);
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
    const hero = findHero(panel);
    if (hero) hero.append(header);
    if (focusedHeaderControl && !focusedHeaderControl.hidden && !panel.contains(doc.activeElement)) {
      focusedHeaderControl.focus({ preventScroll: true });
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
    panel.append(header);
    details?.destroy();
    details = null;
    const screen = getScreen();
    const grid = screen?.viewport;
    const top = restoreFocus ? grid?.scrollTop : 0;
    panel.hidden = true;
    panel.classList.remove('is-restored');
    layout.classList.remove('has-music-panel', 'is-music-panel-compact');
    const space = grid?.firstElementChild;
    if (top > 0 && grid.scrollTop < top && space) {
      // The last rows can be scrolled into the drawer's bottom margin.
      // Keep just enough room on the spacer so viewport height never changes.
      const tail = Math.max(0, Math.ceil(top + grid.clientHeight - space.offsetHeight));
      space.style.marginBottom = `${tail}px`;
      grid.scrollTop = top;
    }
    screen?.markSelection?.();
    if (restoreFocus) screen?.focusTile?.(key, index);
  }

  function reveal(restored) {
    if (!observer && !resizeListener) watchSize();
    panel.classList.toggle('is-restored', restored);
    panel.hidden = false;
    layout.classList.add('has-music-panel');
    const space = getScreen()?.viewport?.firstElementChild;
    if (space) space.style.marginBottom = '';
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
    // The grid keeps its width, so its scroll position and tiles stay put:
    // only the selection marks change.
    const first = !selection;
    selection = { type, key: next.key, index };
    parents.length = 0;
    if (first) reveal(false);
    show(next);
    getScreen()?.markSelection?.();
    closeButton.focus({ preventScroll: true });
  }

  // Plain data describing the open panel (tile, drilled-in subfolders and
  // scroll spots), so the Computer tab can reopen it after a tab switch.
  function snapshot() {
    if (!selection || !item) return null;
    const path = [];
    let node = item;
    for (let depth = 0; depth <= parents.length && node; depth++) {
      path.unshift(node.key);
      node = node.parent;
    }
    const location = details?.focusedRow?.() || { top: details?.viewport?.scrollTop ?? 0 };
    return {
      ...selection,
      path: path[0] === selection.key ? path : [selection.key],
      parents: path[0] === selection.key ? parents.map((entry) => ({ ...entry })) : [],
      location: { ...location, panelTop: panel.scrollTop },
    };
  }

  function restore(view, saved) {
    const type = tileTypes[view];
    if (!saved || selection || type !== saved.type) return false;
    const root = find(type, saved.key);
    if (!root) return false;
    let chain = [root];
    for (const key of saved.path?.slice(1) || []) {
      const child = find('folder', key);
      if (!child || child.parent !== chain.at(-1)) {
        chain = [root];
        break;
      }
      chain.push(child);
    }
    const drilled = chain.length > 1 && chain.length === (saved.parents?.length ?? 0) + 1;
    selection = { type, key: root.key, index: saved.index };
    parents.length = 0;
    if (drilled) parents.push(...saved.parents.map((entry) => ({ ...entry })));
    const exact = drilled || (saved.path?.length ?? 1) === 1;
    reveal(true);
    show(drilled ? chain.at(-1) : root, exact ? saved.location : undefined);
    getScreen()?.markSelection?.();
    return true;
  }

  // Reserve the grid's bottom scroll room before the grid restores its
  // scroll position, so a saved spot near the end is not cut short.
  function reserve(on) {
    if (!selection) layout.classList.toggle('has-music-panel', Boolean(on));
  }

  function playTile(type, next) {
    const entries = type === 'album' ? next.tracks : type === 'artist' ? next.songs : folderPlaybackEntries(next);
    if (entries.length) play(entries, 0);
  }

  return {
    close,
    snapshot,
    restore,
    reserve,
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
