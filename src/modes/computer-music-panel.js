import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget } from '../lib/eq-computer-pins.js';
import { albumsOf, newestAlbums } from '../lib/computer-catalog.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import { computerCover, computerCoverToken, mountAlbumPage } from './computer-albums.js';
import { folderCoverSource, folderPlaybackEntries, mountFolderSongs, mountGroupedSongs, onFolderSpaceDoubleClick } from './computer-browse.js';
import { ALPHA_INDEX_WIDTH } from './computer-alpha-scrubber.js';

// Below this results-area width the rail is dropped: tiles go full width and a
// picked tile opens the full-area sheet with Close.
export const RAIL_MIN_LAYOUT_WIDTH = 720;
// Space between the tile grid and the rail.
export const RAIL_GAP = 12;
export const TILE_GAP = 12;
// Card width + gap: music cards are 156px, movie posters 144px.
export const MUSIC_TILE_STRIDE = 168;
export const MOVIE_TILE_STRIDE = 156;
// The tile grid's stable scrollbar gutter (base.css draws 10px scrollbars).
export const DEFAULT_GUTTER = 10;
const RECENT_LIMIT = 12;
// Song-list spots remembered per tile (oldest dropped first).
const PLACE_LIMIT = 200;
const tileTypes = { albums: 'album', artists: 'artist', genres: 'genre', folders: 'folder' };

const clamp = (low, value, high) => Math.min(high, Math.max(low, value));

// The rail's minimum width: 24% of the area less 48px, kept between 320px and
// 580px (40px to 60px under the earlier clamp(360px, 24%, 640px), which left
// the A-Z index no room), or about 40% while the large video is on, so the
// docked video fits the rail.
export function computerRailMinimum(width, large = false) {
  return large ? clamp(480, width * 0.4, 1400) : clamp(320, width * 0.24 - 48, 580);
}

// Splits the results area into a tile grid that holds a whole number of
// columns (plus its scrollbar gutter and the A-Z index slot, `index`, with no
// dead strip) and a rail that takes all of the rest. Only the area width, the
// large-video switch, the gutter, the slot and the tile stride change the
// answer, so picking or closing a tile never reflows the grid.
export function computerRailGeometry(width, {
  stride = MUSIC_TILE_STRIDE, gap = TILE_GAP, gutter = DEFAULT_GUTTER, large = false, railGap = RAIL_GAP, index = 0,
} = {}) {
  if (!(width >= RAIL_MIN_LAYOUT_WIDTH)) return null;
  const railMin = computerRailMinimum(width, large);
  const columns = Math.max(1, Math.floor((width - railGap - railMin - gutter - index + gap) / stride));
  const grid = columns * stride - gap + gutter + index;
  return { columns, grid, rail: width - grid - railGap, railMin };
}

function setStyle(node, name, value) {
  const style = node?.style;
  if (!style) return;
  if (value != null) style.setProperty?.(name, value);
  else if (typeof style.removeProperty === 'function') style.removeProperty(name);
  else style.setProperty?.(name, '');
}

function sameEntryList(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function sameFolderSubtree(a, b) {
  if (a === b) return true;
  if (!a || !b || a.key !== b.key || a.title !== b.title || a.offline !== b.offline
    || a.error !== b.error || a.artEntryId !== b.artEntryId || a.trackCount !== b.trackCount
    || (a.end - a.start) !== (b.end - b.start) || a.children.size !== b.children.size) return false;
  if (!sameEntryList(a.files, b.files)) return false;
  for (let offset = 0; offset < a.end - a.start; offset++) {
    if (a.entries[a.start + offset] !== b.entries[b.start + offset]) return false;
  }
  for (const [name, child] of a.children) {
    const other = b.children.get(name);
    if (!other || child.key !== other.key || child.title !== other.title
      || child.offline !== other.offline || child.trackCount !== other.trackCount
      || (child.end - child.start) !== (other.end - other.start)) return false;
  }
  return true;
}

function samePanelItem(type, a, b) {
  if (a === b) return true;
  if (!a || !b || a.key !== b.key || a.title !== b.title || a.error !== b.error
    || a.artEntryId !== b.artEntryId || a.artError !== b.artError) return false;
  if (type === 'album') {
    return a.artist === b.artist && a.year === b.year && a.genre === b.genre
      && a.duration === b.duration && a.duration_estimated === b.duration_estimated
      && a.format === b.format && a.formatDetails === b.formatDetails
      && a.showTrackArtist === b.showTrackArtist && sameEntryList(a.tracks, b.tracks);
  }
  if (type === 'artist') return sameEntryList(a.songs, b.songs);
  if (type === 'genre') return sameEntryList(a.entries, b.entries);
  if (type === 'folder') return sameFolderSubtree(a, b);
  return false;
}

function sameOverview(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  const ca = a.counts || [];
  const cb = b.counts || [];
  if (ca.length !== cb.length || ca.some((line, index) => line !== cb[index])) return false;
  const ra = (a.recent || []).slice(0, RECENT_LIMIT);
  const rb = (b.recent || []).slice(0, RECENT_LIMIT);
  if (ra.length !== rb.length) return false;
  return ra.every((album, index) => {
    const other = rb[index];
    return album.key === other.key && album.title === other.title && album.artist === other.artist
      && album.artEntryId === other.artEntryId && album.artError === other.artError
      && album.error === other.error;
  });
}

function panelArtToken(type, next, albums) {
  if (!next) return '';
  if (type === 'folder') return computerCoverToken(next, { coverSource: folderCoverSource });
  if (type === 'album') return computerCoverToken(next);
  const resolved = next.artEntryId || type !== 'genre' ? albums : (albums ?? newestAlbums(albumsOf(next.entries)));
  const cover = next.artEntryId ? next : { ...next, artEntryId: resolved?.[0]?.artEntryId };
  return computerCoverToken(cover);
}

function overviewArtToken(data) {
  return (data?.recent || []).slice(0, RECENT_LIMIT).map((album) => computerCoverToken(album)).join('|');
}

export function mountComputerMusicPanel(layout, {
  find, getScreen, play, loadImage, currentId, technical, offline, onOffline, missing, onMissing, onRescanFolder, windowOptions,
  nowPlaying, overview, onDockChange, onNavigate, places = new Map(), owned: ownedAtStart = false,
  expandLock = null,
}) {
  const { doc, win, ResizeObserver = win?.ResizeObserver } = windowOptions;
  const panel = doc.createElement('section');
  panel.id = 'computer-music-panel';
  panel.className = 'computer-music-panel';
  panel.setAttribute('role', 'region');
  panel.tabIndex = -1;
  panel.hidden = true;
  layout.append(panel);

  function button(text, action, className = 'btn') {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = className;
    node.textContent = text;
    node.addEventListener('click', action);
    return node;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const EXPAND_PATHS = ['M2.5 3.5 L8 8 L13.5 3.5', 'M2.5 8 L8 12.5 L13.5 8'];
  const COLLAPSE_PATHS = ['M2.5 7.5 L8 3 L13.5 7.5', 'M2.5 12 L8 7.5 L13.5 12'];

  function svgIcon(paths) {
    const svg = doc.createElementNS ? doc.createElementNS(SVG_NS, 'svg') : doc.createElement('svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of paths) {
      const path = doc.createElementNS ? doc.createElementNS(SVG_NS, 'path') : doc.createElement('path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  function setGlyph(node, paths) {
    for (const child of [...(node.children || [])]) {
      if (String(child.tagName).toLowerCase() === 'svg') child.remove();
    }
    node.append(svgIcon(paths));
  }

  function iconButton(className, action) {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = className;
    node.hidden = true;
    node.addEventListener('click', action);
    node.addEventListener('keydown', (event) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (typeof node.click === 'function') return;
      event.preventDefault();
      event.stopPropagation();
      action();
    });
    return node;
  }

  const header = doc.createElement('div');
  header.className = 'computer-music-panel-header';
  const closeButton = button('Close', () => close());
  // Left arrow, written as a code point so this file stays ASCII.
  const backButton = button(String.fromCharCode(0x2190), back);
  const expandAllButton = iconButton('btn computer-tree-btn computer-tree-expand', () => {
    if (details?.allExpanded?.()) details.collapseAll();
    else details?.expandAll?.();
  });
  const rescanButton = button('Rescan', () => onRescanFolder?.(item));
  rescanButton.setAttribute('aria-label', 'Rescan this folder');
  rescanButton.title = 'Rescan this folder for added or removed files';
  rescanButton.hidden = true;
  const headerActions = { back: backButton, expand: expandAllButton, rescan: rescanButton, close: closeButton };
  for (const [name, control] of Object.entries(headerActions)) {
    if (control.dataset) control.dataset.heroAction = name;
  }
  header.append(backButton, expandAllButton, rescanButton, closeButton);
  panel.append(header);

  // selection: the tile the user pinned. Without one, the docked rail follows
  // local playback (following) or shows the library overview.
  let selection;
  let following;
  // Issue #6: once the user has opened something in the rail, it never moves
  // back to the playing music on its own (a closed pin, a new track, another
  // view and back): it shows what the user chose, or the overview. The player
  // bar's Show in Computer (locate) brings the playing music back on request.
  let owned = ownedAtStart === true;
  let idleKey = null;
  let idleData;
  let recentCards = new Map();
  let shownArtToken = '';
  let item;
  let details;
  let observer;
  let appObserver;
  let resizeListener;
  let railView = null;
  let gridViewport = null;
  let docked = false;
  let inSetRail = false;
  let geometryKey = '';
  let railRight = null;
  let restoreRescanFocus = false;
  const parents = [];
  // Issue #6: the song list of every folder, album, artist or genre keeps the
  // spot the user left it at, so going from one tile to another and back (or
  // to another tab and back) never resets a list to its top. The Computer tab
  // hands the same map back on its next mount.
  let shownType = null;
  function placeKey(type, node) {
    return type && node?.key != null ? `${type}:${node.key}` : '';
  }
  function rememberPlace() {
    const key = placeKey(shownType, item);
    const viewport = details?.viewport;
    if (!key || !viewport) return;
    places.delete(key);
    places.set(key, {
      top: details.position?.() ?? viewport.scrollTop ?? 0,
      panelTop: panel.scrollTop || 0,
      sort: details.sortChoice?.(),
      expanded: typeof details.expandedKeys === 'function' ? details.expandedKeys() : [],
    });
    while (places.size > PLACE_LIMIT) places.delete(places.keys().next().value);
  }
  let secondPress = false;
  let suppressNextDblclick = false;
  let lastTilePress = null;
  const DOUBLE_CLICK_MS = 500;
  const DOUBLE_CLICK_RADIUS_PX = 14;
  const nowMs = () => (win?.performance || performance).now();
  const appNode = () => doc.getElementById?.('app');
  const musicRail = () => docked && railView != null && railView !== 'movies';

  function isTilePlaying(type, next) {
    const activeId = currentId?.();
    if (!activeId || !next) return false;
    const rawId = activeId.startsWith('computer:') ? activeId.slice('computer:'.length) : activeId;
    const matches = (entry) => entry && (entry.id === rawId || entry.id === activeId);
    if (type === 'album') return Boolean(next.tracks?.some(matches));
    if (type === 'artist') return Boolean(next.songs?.some(matches));
    if (type === 'genre') return Boolean(next.entries?.some(matches));
    if (type === 'folder') {
      for (let i = next.start; i < next.end; i++) if (matches(next.entries[i])) return true;
    }
    return false;
  }

  function isFollowUpPress(event) {
    if (!lastTilePress || event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    const { card, replacesCard, at, x, y } = lastTilePress;
    if (!card.contains(event.target) && (!replacesCard || !panel.contains(event.target))) return false;
    if (event.detail === 2) return true;
    if (nowMs() - at > DOUBLE_CLICK_MS) return false;
    const dx = Number(event.clientX) - x;
    const dy = Number(event.clientY) - y;
    return Number.isFinite(dx) && Number.isFinite(dy)
      && (dx * dx + dy * dy) <= DOUBLE_CLICK_RADIUS_PX * DOUBLE_CLICK_RADIUS_PX;
  }

  // A double-click on a tile pins it on the first press and plays on the
  // second. Opening a narrow sheet or a Recently Added card can put new
  // content under the pointer and reset the native click count.
  layout.addEventListener('mousedown', (event) => {
    secondPress = isFollowUpPress(event);
    suppressNextDblclick = false;
    if (!secondPress) lastTilePress = null;
  }, true);
  layout.addEventListener('click', (event) => {
    if (!secondPress || !lastTilePress || !event.detail) return;
    const { card, replacesCard, type, key } = lastTilePress;
    lastTilePress = null;
    secondPress = false;
    if (!card.contains(event.target) && (!replacesCard || !panel.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
    suppressNextDblclick = true;
    const next = type === 'genre' ? null : find(type, key);
    if (next && !isTilePlaying(type, next)) playTile(type, next, card);
  }, true);
  layout.addEventListener('dblclick', (event) => {
    if (suppressNextDblclick) {
      event.preventDefault();
      event.stopPropagation();
      suppressNextDblclick = false;
    }
  }, true);

  // Issue #6: offsetWidth and clientWidth are each rounded to whole pixels, so
  // on a box with a fractional width (Windows display scaling at 125%, 175%)
  // their difference can come out a pixel short of the real scrollbar. The
  // undocked grid measured 9px for a 10px scrollbar at 175%, the docked grid
  // was then a pixel too narrow for its columns and lost one, and the next
  // measure (10px, docked) gave it back with the list scrolled rows away. The
  // exact box width rounded up never comes out short.
  function gutterWidth() {
    const outer = Number(gridViewport?.offsetWidth);
    const inner = Number(gridViewport?.clientWidth);
    if (!Number.isFinite(outer) || !Number.isFinite(inner) || inner <= 0 || outer < inner) return DEFAULT_GUTTER;
    const exact = Number(gridViewport.getBoundingClientRect?.()?.width);
    if (!Number.isFinite(exact) || exact <= 0) return DEFAULT_GUTTER;
    if (outer === inner) return 0; // Overlay scrollbar on a fractional box.
    return Math.max(outer - inner, Math.ceil(exact - inner));
  }

  // A results area with no box (not laid out, or hidden) never docks.
  function layoutWidth() {
    const width = Number(layout.getBoundingClientRect?.()?.width);
    return width > 0 ? width : 0;
  }

  // Measures the results area and docks or drops the rail. The grid and rail
  // widths go to CSS as --computer-grid-w and --computer-rail-w (the rail width
  // and right edge also on #app, so the docked video can line up with it).
  function resize() {
    const app = appNode();
    const width = railView ? layoutWidth() : 0;
    const nextDocked = railView != null && width >= RAIL_MIN_LAYOUT_WIDTH;
    const large = app?.classList.contains('video-large') === true;
    const geometry = nextDocked ? computerRailGeometry(width, {
      stride: railView === 'movies' ? MOVIE_TILE_STRIDE : MUSIC_TILE_STRIDE, gutter: gutterWidth(), large,
      // The docked grid always keeps the A-Z slot, so the split never moves
      // when the index comes or goes (a sort or a search).
      index: ALPHA_INDEX_WIDTH,
    }) : null;
    const key = geometry ? `${railView === 'movies' ? 'movies' : 'music'}:${geometry.grid}:${geometry.rail}` : '';
    if (key !== geometryKey) {
      geometryKey = key;
      setStyle(layout, '--computer-grid-w', geometry ? `${geometry.grid}px` : null);
      setStyle(layout, '--computer-rail-w', geometry ? `${geometry.rail}px` : null);
      setStyle(app, '--computer-rail-w', geometry ? `${geometry.rail}px` : null);
    }
    let right = null;
    if (geometry) {
      const box = app?.getBoundingClientRect?.();
      const own = layout.getBoundingClientRect?.();
      if (box && own && Number.isFinite(box.right - own.right)) right = `${Math.max(0, box.right - own.right)}px`;
    }
    if (right !== railRight) {
      railRight = right;
      setStyle(app, '--computer-rail-right', right);
    }
    layout.classList.toggle('has-docked-rail', Boolean(geometry));
    if (layout.dataset) {
      if (geometry) layout.dataset.rail = railView === 'movies' ? 'movies' : 'music';
      else delete layout.dataset.rail;
    }
    // A large or centered floating picture can still cross the start of
    // the rail. Give its contents scroll room without shortening the rail.
    const dock = doc.getElementById?.('video-dock');
    const floating = dock?.dataset?.dockPosition === 'bottom-center' || dock?.dataset?.dockPosition === 'bottom-left';
    const picture = geometry && floating && app?.classList.contains('has-video') && doc.fullscreenElement !== dock
      ? dock.getBoundingClientRect() : null;
    const layoutBox = picture && layout.getBoundingClientRect();
    layout.toggleAttribute?.('data-video-over-rail', Boolean(picture?.width > 0
      && picture.right > layoutBox.left + geometry.grid + RAIL_GAP && picture.left < layoutBox.right));
    layout.classList.toggle('is-music-panel-compact', !geometry && railView != null && railView !== 'movies');
    if (nextDocked !== docked) {
      docked = nextDocked;
      settle();
      // setRail runs inside a render, which checks the dock itself.
      if (!inSetRail) onDockChange?.(docked);
    }
  }

  function watchSize() {
    if (observer || resizeListener) return;
    if (ResizeObserver) {
      observer = new ResizeObserver(resize);
      observer.observe(layout);
      const dock = doc.getElementById?.('video-dock');
      if (dock) observer.observe(dock);
    } else if (win) {
      resizeListener = new AbortController();
      win.addEventListener('resize', resize, { signal: resizeListener.signal });
    }
    const app = appNode();
    const MutationObs = win?.MutationObserver || globalThis.MutationObserver;
    if (app && typeof MutationObs === 'function') {
      appObserver = new MutationObs(resize);
      appObserver.observe(app, { attributes: true, attributeFilter: ['class'] });
      const dock = doc.getElementById?.('video-dock');
      if (dock) appObserver.observe(dock, { attributes: true, attributeFilter: ['data-dock-position', 'hidden'] });
    }
  }

  function unwatchSize() {
    observer?.disconnect();
    observer = null;
    appObserver?.disconnect();
    appObserver = null;
    resizeListener?.abort();
    resizeListener = null;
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

  function syncHeader() {
    closeButton.hidden = !selection;
    header.hidden = closeButton.hidden && backButton.hidden && rescanButton.hidden
      && expandAllButton.hidden;
  }

  // 'all' when the lock is on and this is a new folder view. keepTree keeps a
  // temporary fold (a manual collapse, or Back) even while the lock is on.
  function folderTreeExpanded(saved) {
    const locked = expandLock?.get?.() === true;
    if (saved?.keepTree) return Array.isArray(saved.expanded) ? saved.expanded : [];
    if (locked) return 'all';
    return Array.isArray(saved?.expanded) ? saved.expanded : [];
  }

  function refreshPlace(focused = details.focusedRow?.()) {
    // A scan can temporarily leave a manually folded tree flat or fully open.
    const manualTreeOverride = details.hasManualTreeOverride?.() === true;
    return {
      ...focused,
      top: details.viewport?.scrollTop ?? focused?.top ?? 0,
      panelTop: panel.scrollTop,
      sort: details.sortChoice?.(),
      expanded: details.expandedKeys?.() ?? [],
      manualTreeOverride,
      keepTree: expandLock?.get?.() !== true || manualTreeOverride,
    };
  }

  function syncTreeControls() {
    const active = shownType === 'folder' && details?.hasSubfolders?.() === true;
    expandAllButton.hidden = !active;
    if (active) {
      const all = details.allExpanded() === true;
      const expandLabel = all ? 'Collapse all subfolders' : 'Expand all subfolders';
      expandAllButton.title = expandLabel;
      expandAllButton.setAttribute('aria-label', expandLabel);
      setGlyph(expandAllButton, all ? COLLAPSE_PATHS : EXPAND_PATHS);
    }
    syncHeader();
  }

  function show(next, saved, type = selection?.type ?? following?.type, { force = false } = {}) {
    const sameIdentity = type === shownType && next.key === item?.key;
    if (item && !sameIdentity) onNavigate?.();
    const focusedHeroAction = sameIdentity && panel.contains(doc.activeElement)
      ? doc.activeElement.dataset?.heroAction : undefined;
    rememberPlace();
    // A list shown again (pinned, or followed while it plays) comes back
    // where it was left.
    if (saved === undefined) saved = places.get(placeKey(type, next));
    // A play-time duration or loudness update can change the songs table.
    // Keep the decoded hero (and any pending load) when its source is unchanged.
    const albums = type === 'genre' ? newestAlbums(albumsOf(next.entries)) : undefined;
    const token = panelArtToken(type, next, albums);
    const heroCover = !force && sameIdentity && next.title === item.title
      && token === shownArtToken
      ? details?.cover : undefined;
    panel.append(header);
    details?.destroy({ keepCover: Boolean(heroCover) });
    recentCards.clear();
    shownArtToken = token;
    item = next;
    shownType = type;
    panel.classList.remove('is-overview');
    panel.classList.toggle('is-following', !selection);
    panel.setAttribute('aria-label', selection ? `Songs in ${item.title}` : `Now playing from ${item.title}`);
    backButton.hidden = !parents.length;
    if (item.parent && parents.length) {
      const parent = find('folder', parents.at(-1).parentKey) || item.parent;
      backButton.setAttribute('aria-label', 'Back to ' + parent.title);
    }
    const options = { loadImage, heroCover, play, currentId, technical, offline, onOffline, missing, onMissing, windowOptions, saved };
    rescanButton.hidden = type !== 'folder' || !onRescanFolder;
    syncHeader();
    if (type === 'album') {
      details = mountAlbumPage(panel, item, {
        ...options,
        onPlay: (index, opts, entries, target) => play(entries, index, opts, {
          kind: 'album', key: `album:${item.key}`, label: `Album: ${item.title}`,
        }, target),
        scrollTop: saved?.top, restoreFocus: saved?.key == null ? undefined : saved,
      });
    } else if (type === 'folder') {
      details = mountFolderSongs(panel, item, {
        ...options,
        treeExpanded: folderTreeExpanded(saved),
        onTreeChange: syncTreeControls,
        openFolder(child, location) {
          // Browsing into a followed folder pins it, so playback stops moving it.
          if (!selection && following) {
            selection = { type: 'folder', key: following.item.key, index: -1, origin: 'rail' };
            following = null;
            owned = true;
            idleKey = null;
            getScreen()?.markSelection?.();
          }
          parents.push({
            ...refreshPlace(location),
            parentKey: item.key,
            keepTree: true,
          });
          show(find('folder', child.key) || child);
          backButton.focus({ preventScroll: true });
        },
      });
    } else {
      details = mountGroupedSongs(panel, type, item, albums, options);
    }
    syncTreeControls();
    const hero = findHero(panel);
    if (hero) hero.append(header);
    const action = details.heroActions?.[focusedHeroAction] ?? (!header.hidden && headerActions[focusedHeroAction]);
    if (action && !action.hidden && !action.disabled) action.focus({ preventScroll: true });
    panel.scrollTop = saved?.panelTop ?? 0;
  }

  // The rail's resting page when nothing is pinned or playing: library counts
  // and the most recently added albums.
  function showOverview(data) {
    if (item) onNavigate?.();
    rememberPlace();
    panel.append(header);
    details?.destroy();
    recentCards.clear();
    shownArtToken = overviewArtToken(data);
    item = null;
    shownType = null;
    following = null;
    parents.length = 0;
    backButton.hidden = true;
    rescanButton.hidden = true;
    syncTreeControls();
    panel.classList.add('is-overview');
    panel.classList.remove('is-following');
    panel.setAttribute('aria-label', 'Music overview');
    const page = doc.createElement('div');
    page.className = 'computer-rail-overview';
    const title = doc.createElement('h2');
    title.className = 'computer-rail-title';
    title.textContent = 'Your music';
    const stats = doc.createElement('ul');
    stats.className = 'computer-rail-stats';
    for (const line of [...(data.counts || []), data.length].filter(Boolean)) {
      const stat = doc.createElement('li');
      stat.textContent = line;
      stats.append(stat);
    }
    page.append(title, stats);
    const disposers = [];
    const recent = (data.recent || []).slice(0, RECENT_LIMIT);
    if (recent.length) {
      const heading = doc.createElement('h3');
      heading.className = 'computer-rail-subtitle';
      heading.textContent = 'Recently added';
      const list = doc.createElement('ul');
      list.className = 'computer-rail-recent';
      for (const album of recent) {
        const entry = doc.createElement('li');
        const card = button('', (event) => {
          if ((event.detail ?? 0) <= 1) open('album', find('album', album.key) || album, -1, event, 'rail');
        }, 'computer-rail-card');
        recentCards.set(album.key, card);
        card.title = [album.title, album.artist].filter(Boolean).join(' - ');
        const { tile, dispose } = computerCover(doc, album, { loadImage, priority: 20 });
        if (dispose) disposers.push(dispose);
        const name = doc.createElement('span');
        name.className = 'computer-rail-card-title';
        name.textContent = album.title;
        const artist = doc.createElement('span');
        artist.className = 'computer-rail-card-artist';
        artist.textContent = album.artist || '';
        card.append(tile, name, artist);
        attachCollectionDrag(card, () => album);
        entry.append(card);
        computerEqControl(entry, entry, containerTarget('music', album), 'card');
        list.append(entry);
      }
      page.append(heading, list);
    }
    panel.append(page);
    details = {
      viewport: page,
      focusedRow: () => null,
      markPlaying() {},
      markFavorites() {},
      destroy() {
        for (const dispose of disposers) dispose();
        page.remove();
      },
    };
    panel.scrollTop = 0;
  }

  // Follow playback until the user browses. After that, Close shows the overview.
  function showIdle(force = false) {
    const target = owned ? null : nowPlaying?.(railView) || null;
    const key = target ? `${target.type}:${target.item.key}` : 'overview';
    const data = target?.item ?? overview?.();
    const nextArtToken = target ? panelArtToken(target.type, target.item) : overviewArtToken(data);
    const same = key === idleKey && nextArtToken === shownArtToken && (data === idleData
      || (target ? samePanelItem(target.type, idleData, data) : sameOverview(idleData, data)));
    reveal(true);
    if (same && !force) {
      idleData = data;
      if (target) {
        following = target;
        item = target.item;
      }
      details?.markPlaying?.();
      return;
    }
    const focusInside = panel.contains(doc.activeElement) && doc.activeElement !== panel;
    const focusedRecent = focusInside && [...recentCards].find(([, card]) => card === doc.activeElement)?.[0];
    idleKey = key;
    idleData = data;
    parents.length = 0;
    if (target) {
      following = target;
      const sameFolder = target.type === 'folder' && shownType === 'folder' && target.item.key === item?.key;
      show(target.item, sameFolder ? refreshPlace() : undefined, target.type, { force });
    } else showOverview(data || {});
    if (focusInside && !panel.contains(doc.activeElement)) {
      (recentCards.get(focusedRecent) || panel).focus({ preventScroll: true });
    }
  }

  function hide() {
    rememberPlace();
    idleKey = null;
    idleData = null;
    recentCards.clear();
    shownArtToken = '';
    following = null;
    item = null;
    shownType = null;
    parents.length = 0;
    panel.append(header);
    details?.destroy();
    details = null;
    syncTreeControls();
    panel.hidden = true;
    panel.classList.remove('is-restored', 'is-overview', 'is-following');
    layout.classList.remove('has-music-panel');
  }

  // Puts the panel in the state that fits now when nothing is pinned.
  function settle() {
    if (selection) {
      reveal(true);
      return;
    }
    if (musicRail()) showIdle();
    else if (!panel.hidden || details) {
      const focused = panel.contains(doc.activeElement);
      hide();
      if (focused) getScreen()?.focus?.();
    }
  }

  onFolderSpaceDoubleClick(panel, (event) => {
    if (shownType === 'folder' && parents.length) back(event);
  });

  function back(event) {
    if (!parents.length || !item.parent) return;
    const saved = parents.pop();
    const parent = find('folder', saved.parentKey || item.parent.key) || item.parent;
    if (event?.type === 'dblclick' || event?.pointerType || event?.detail > 0) {
      // Restore the view without focusing a row and revealing its EQ control.
      show(parent, { ...saved, key: undefined });
      (backButton.hidden ? panel : backButton).focus({ preventScroll: true });
    } else {
      show(parent, saved);
    }
  }

  // Close returns the docked rail to its overview and dismisses a narrow sheet.
  function close(restoreFocus = true) {
    lastTilePress = null;
    secondPress = false;
    suppressNextDblclick = false;
    if (!selection) return;
    if (item) onNavigate?.();
    restoreRescanFocus = false;
    rememberPlace();
    const { key, index, origin } = selection;
    selection = item = null;
    shownType = null;
    parents.length = 0;
    panel.append(header);
    details?.destroy();
    details = null;
    idleKey = null;
    const screen = getScreen();
    if (musicRail()) showIdle(true);
    else hide();
    screen?.markSelection?.();
    if (!restoreFocus) return;
    if (origin === 'rail' && !panel.hidden) {
      (recentCards.get(key) || panel).focus({ preventScroll: true });
    } else screen?.focusTile?.(key, index);
  }

  function reveal(restored) {
    panel.classList.toggle('is-restored', restored);
    panel.hidden = false;
    layout.classList.add('has-music-panel');
  }

  function open(type, next, index, event, origin = 'tile') {
    const pointerClick = event?.type === 'click' && event.detail === 1;
    const first = !selection && panel.hidden;
    lastTilePress = pointerClick && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey
      ? {
        card: event.currentTarget, type, key: next.key,
        replacesCard: origin === 'rail' || (!docked && first),
        at: nowMs(), x: event.clientX, y: event.clientY,
      }
      : null;
    if (selection?.type === type && selection.key === next.key) {
      // A pointer click may be the start of playback. Keep the details
      // mounted through both presses. Keyboard activation can still unpin.
      if (!pointerClick || type === 'genre') close();
      return;
    }
    // The grid keeps its width, so its scroll position and tiles stay put:
    // only the selection marks change.
    selection = { type, key: next.key, index, origin };
    following = null;
    owned = true;
    idleKey = null;
    parents.length = 0;
    reveal(!first);
    show(next);
    getScreen()?.markSelection?.();
    closeButton.focus({ preventScroll: true });
  }

  // Plain data describing the pinned tile (drilled-in subfolders and scroll
  // spots), so the Computer tab can pin it again after a tab switch.
  function snapshot() {
    rememberPlace();
    if (!selection || !item) return null;
    const path = [...parents.map((parent) => parent.parentKey), item.key];
    const location = details?.focusedRow?.() || { top: details?.viewport?.scrollTop ?? 0 };
    return {
      ...selection,
      path: path[0] === selection.key ? path : [selection.key],
      parents: path[0] === selection.key ? parents.map((entry) => ({ ...entry })) : [],
      location: {
        ...location,
        top: details?.viewport?.scrollTop ?? location.top ?? 0,
        panelTop: panel.scrollTop,
        expanded: typeof details?.expandedKeys === 'function' ? details.expandedKeys() : [],
      },
    };
  }

  function restore(view, saved) {
    if (!saved || selection) return false;
    const { type, origin = 'tile' } = saved;
    if (tileTypes[view] !== type && !(origin === 'rail' && type === 'album')) return false;
    const root = find(type, saved.key);
    if (!root || (type === 'folder' && root.end === root.start)) return false;
    let chain = [root];
    for (const key of saved.path?.slice(1) || []) {
      const child = find('folder', key);
      let ancestor = child?.parent;
      while (ancestor && ancestor !== chain.at(-1)) ancestor = ancestor.parent;
      if (!ancestor) {
        chain = [root];
        break;
      }
      chain.push(child);
    }
    const drilled = chain.length > 1 && chain.length === (saved.parents?.length ?? 0) + 1;
    selection = { type, key: root.key, index: saved.index, origin };
    following = null;
    owned = true;
    idleKey = null;
    parents.length = 0;
    if (drilled) parents.push(...saved.parents.map((entry) => ({ ...entry })));
    const exact = drilled || (saved.path?.length ?? 1) === 1;
    reveal(true);
    show(drilled ? chain.at(-1) : root, exact ? saved.location : undefined);
    getScreen()?.markSelection?.();
    return true;
  }

  // Show in Computer: pins `root` (the tile in the grid), opens the folders
  // below it down to `path` (keys, outermost first) as if the user had
  // clicked through them, and brings the playing file's row into view.
  function locate(type, root, path = [], entryId = null) {
    let node = root;
    rememberPlace();
    parents.length = 0;
    for (const key of path) {
      const child = find('folder', key);
      if (!child || child.parent !== node) break;
      parents.push({ ...places.get(placeKey('folder', node)), parentKey: node.key });
      node = child;
    }
    selection = { type, key: root.key, index: -1, origin: 'tile' };
    following = null;
    idleKey = null;
    owned = true;
    reveal(true);
    show(node);
    if (entryId != null) details?.revealEntry?.(entryId);
    getScreen()?.markSelection?.();
  }

  function playTile(type, next, target) {
    const entries = type === 'album' ? next.tracks : type === 'artist' ? next.songs : folderPlaybackEntries(next);
    if (!entries.length) return;
    const scope = type === 'album'
      ? { kind: 'album', key: `album:${next.key}`, label: `Album: ${next.title}` }
      : type === 'artist'
        ? { kind: 'artist', key: `artist:${next.key}`, label: `Artist: ${next.title}` }
        : { kind: 'folder', key: `folder:${next.key}`, label: `Folder: ${next.title}` };
    play(entries, 0, undefined, scope, target);
  }

  // view: the tile view that owns the rail ('albums', 'artists', 'genres',
  // 'folders' or 'movies'), or null when the current view has no rail.
  function setRail(view, viewport) {
    const next = view || null;
    const changed = next !== railView;
    const viewportChanged = gridViewport !== viewport;
    gridViewport = viewport;
    railView = next;
    inSetRail = true;
    try {
      if (railView) {
        // The observers catch later size changes; measure now only when the
        // rail is new, so typing in the search box forces no layout.
        const fresh = !observer && !resizeListener;
        watchSize();
        if (changed || fresh || viewportChanged) resize();
      } else if (changed) {
        unwatchSize();
        resize();
      }
    } finally {
      inSetRail = false;
    }
    if (changed || !selection) {
      if (changed) idleKey = null;
      settle();
    }
  }

  return {
    close,
    snapshot,
    restore,
    setRail,
    resize,
    isDocked: () => docked,
    hasDetails: () => Boolean(selection),
    locate,
    isOwned: () => owned,
    stopFollowing() { owned = true; },
    setScanning(scanning) {
      const busy = Boolean(scanning);
      if (busy) {
        if (doc.activeElement === rescanButton) {
          restoreRescanFocus = true;
          (closeButton.hidden ? panel : closeButton).focus({ preventScroll: true });
        }
        rescanButton.disabled = true;
        return;
      }
      rescanButton.disabled = false;
      if (restoreRescanFocus) {
        restoreRescanFocus = false;
        if ((doc.activeElement === closeButton || doc.activeElement === panel) && !rescanButton.hidden) {
          rescanButton.focus({ preventScroll: true });
        }
      }
    },
    selectedKey: () => selection?.key ?? null,
    markPlaying() {
      if (!selection && musicRail()) showIdle();
      else details?.markPlaying();
    },
    syncShuffle: () => details?.syncShuffle?.(),
    // The toolbar's global Always-expand control. Expands the folder that is
    // open now; folders opened later expand through folderTreeExpanded.
    expandOpenTree() {
      if (shownType === 'folder') details?.expandAll?.();
    },
    markFavorites: () => details?.markFavorites(),
    tileActions(view) {
      const type = tileTypes[view];
      return {
        controls: panel.id,
        expanded: (tile) => selection?.key === tile.key,
        onOpen: (tile, index, event) => open(type, tile, index, event),
        onPlay: type === 'genre' ? undefined : (tile, _options, card) => {
          if (selection?.key === tile.key && isTilePlaying(type, tile)) return;
          playTile(type, tile, card);
        },
      };
    },
    refresh(force) {
      if (!selection) {
        if (musicRail()) showIdle(force);
        return;
      }
      const { type, key } = selection;
      const selected = find(type, key);
      const focus = panel.contains(doc.activeElement);
      if (!selected || (type === 'folder' && selected.end === selected.start)) {
        const removedPlace = placeKey(type, item);
        close(focus);
        places.delete(removedPlace);
        return;
      }
      const next = item.key === key ? selected : find(type, item.key);
      if (!force && next && samePanelItem(type, item, next) && panelArtToken(type, next) === shownArtToken) {
        item = next;
        return;
      }
      if (next) {
        show(next, refreshPlace(), undefined, { force });
      } else {
        const removedPlace = placeKey(type, item);
        const rootPlace = parents[0];
        parents.length = 0;
        show(selected, rootPlace, type, { force });
        places.delete(removedPlace);
      }
      if (focus && !panel.contains(doc.activeElement)) closeButton.focus({ preventScroll: true });
    },
    destroy() {
      selection = null;
      setRail(null, null);
      hide();
    },
  };
}
