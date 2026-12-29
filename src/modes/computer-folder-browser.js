import { normalizeComputerFolderLayout } from '../lib/state.js';
import { computerEqControl } from '../lib/eq-computer-controls.js';
import { folderTarget } from '../lib/eq-computer-pins.js';
import { releaseEqControl } from '../lib/eq-quick-menu.js';
import { bindShuffleIndicator } from './computer-shuffle-indicator.js';
import { computerArtSource } from '../lib/artwork.js';
import {
  booksOf, computerSearchHits, entrySearch, folderSearch, isAudioSnippet, pluralCount, sortBy,
} from '../lib/computer-catalog.js';
import { COMPUTER_OFFLINE_TOOLTIP } from '../lib/computer-play.js';
import {
  mountComputerCards, folderIcon, offlineBadge, onFolderSpaceDoubleClick, restoreDetailAction,
  tagDetailActions,
} from './computer-albums.js';
import {
  AUDIO_COLUMNS, audioTableSort, computerTableSort, mountComputerTable, SONG_COLUMNS, trackColumns,
  videoColumns,
} from './computer-table.js';
import { isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';
import { mountFilmShowcase, showcaseMovie } from './computer-film-showcase.js';
import { computerGroupStar } from './computer-star.js';
import { effectiveFolderYear, folderOrder, setFolderOrder, sortChildFolders } from '../lib/computer-folder-order.js';
import { attachCollectionDrag, reorderKeyedList } from '../lib/computer-selection.js';
import { songs, syncShuffleButton, element, button, update, musicSongsPage } from './computer-groups.js';
import {
  closeFolderRename, closeFolderRenameFor, openFolderRenamePopover, syncFolderRename,
} from './computer-folder-rename.js';

const folderScope = (folder) => (folder ? { kind: 'folder', key: `folder:${folder.key}`, label: `Folder: ${folder.title}` } : null);
const RENAME_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

export function folderPlaybackEntries(folder, sort) {
  // Follow the tree's child-first display, including collapsed folders.
  const entries = [];
  const pending = [folder];
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (const entry of sort?.apply(node) ?? node) if (!isAudioSnippet(entry)) entries.push(entry);
    } else {
      pending.push(node.files);
      const children = sortChildFolders(node);
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
  }
  return entries;
}
const catalogFolderLists = new WeakMap();
function catalogFolderEntries(folder) {
  if (!catalogFolderLists.has(folder)) {
    catalogFolderLists.set(folder, folder.entries.slice(folder.start, folder.end).filter(entry => !isAudioSnippet(entry)));
  }
  return catalogFolderLists.get(folder);
}

const folderCount = (folder) => folder.trackCount || folder.end - folder.start;
const folderBooks = new WeakMap();
// Audiobook folders count books, not files: a ten-part book is one book.
function folderBooksFor(folder) {
  if (!folderBooks.has(folder)) folderBooks.set(folder, booksOf(folder.entries.slice(folder.start, folder.end)));
  return folderBooks.get(folder);
}
const folderBookCount = (folder) => folderBooksFor(folder).length;
function singleBookInFolder(folder) {
  if (!folder || folder.children.size > 0) return null;
  const books = folderBooksFor(folder);
  return books.length === 1 && books[0].entries.length > 0 ? books[0] : null;
}

function playFolderRow(play, entries, index, fallbackFolder = null, options, sort, target) {
  const entry = entries[index];
  const scope = fallbackFolder ? folderScope(fallbackFolder) : undefined;
  if (isAudioSnippet(entry)) return play([entry], 0, undefined, scope, target);
  const direct = entries.filter((file) => !isAudioSnippet(file));
  if (direct.length <= 1 && fallbackFolder && !sort?.choice) {
    const broader = sort ? folderPlaybackEntries(fallbackFolder) : catalogFolderEntries(fallbackFolder).slice();
    const broaderIndex = broader.indexOf(entry);
    if (broader.length > 1 && broaderIndex >= 0) return play(broader, broaderIndex, options, scope, target);
  }
  return play(direct, direct.indexOf(entry), options, scope, target);
}

// A folder on a drive that is not connected still asks: the app answers from its picture cache,
// and a 404 leaves the initials tile.
export function folderCoverSource(folder) {
  if (folder.start === folder.end) return '';
  return computerArtSource(folder.artEntryId, { folderDepth: JSON.parse(folder.key).length - 1 });
}

/**
 * The folders a Folders page lists with no search: a folder's subfolders,
 * or at the top the saved folders. A single saved folder shows its
 * subfolders instead, plus itself when it holds loose files.
 */
export function topFolders(tree, folder, { isVideo = false, docked = false } = {}) {
  if (folder) return [...folder.children.values()];
  const nonEmptyRoots = tree.roots.filter((root) => root.end > root.start);
  const onlyRoot = nonEmptyRoots.length === 1 ? nonEmptyRoots[0] : null;
  const unwrapRoot = onlyRoot && onlyRoot.children.size > 0
    && (onlyRoot.files.length === 0 || (!isVideo && docked));
  if (!unwrapRoot) return nonEmptyRoots;
  return [...onlyRoot.children.values(), ...(onlyRoot.files.length ? [onlyRoot] : [])];
}

/**
 * The folders a search shows, each once: first every folder at or below
 * `directories` whose title matches (tree order, so a deep "ATB" folder
 * surfaces), then the folders with a matching file directly inside them.
 * Opening one of those cards puts the matching file in the folder's list.
 */
export function searchFolders(directories, text, hits) {
  const named = folderSearch(text);
  if (!named) return directories;
  const names = [];
  const files = [];
  const pending = directories.filter(({ start, end }) => end > start).reverse();
  while (pending.length) {
    const node = pending.pop();
    if (named(node)) names.push(node);
    else if (hits?.folderHits(node) > 0 && (!node.children.size || node.files.some(hits.has))) files.push(node);
    const below = [...node.children.values()];
    for (let index = below.length - 1; index >= 0; index--) pending.push(below[index]);
  }
  return names.concat(files);
}

export { onFolderSpaceDoubleClick };

const FOLDER_LAYOUTS = [
  ['inline', 'Inline', 'Folders inline in grid', 'M0 1h3l1 1h3v5H0ZM9 2h6v5H9ZM0 9h7v5H0ZM9 9h6v5H9Z'],
  ['compact', 'Compact bar', 'Folders in compact bar', 'M0 1h15v3H0ZM0 6h15v1H0ZM0 9h15v1H0ZM0 12h15v1H0Z'],
  ['cards', 'Top cards', 'Folders as top cards', 'M0 1h4v6H0ZM5.5 1h4v6h-4ZM11 1h4v6h-4ZM0 9h15v1H0ZM0 12h15v1H0Z'],
];

export function mountFolderBrowser(host, tree, folder, {
  restorePageFocus,
  kind, query = '', open, onBack, goToFolder, play, currentId, technical, windowOptions, saved, empty, offline, onOffline, missing, onMissing, loadImage, tileActions,
  openBook, videoTitleSource, onRenameFolder, searchHits, fileView = 'list',
  folderLayout = 'inline', onFolderLayoutChange, appState, onNavigate, onAddToPlaylist,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  const isVideo = kind === 'videos';
  const isBooks = kind === 'audiobooks';
  const tableColumns = isVideo ? videoColumns(videoTitleSource) : isBooks ? SONG_COLUMNS : AUDIO_COLUMNS;
  const sort = isVideo
    ? computerTableSort(tableColumns, () => screen.updateQuery(query), saved?.sort, { video: true })
    : audioTableSort(tableColumns, () => screen.updateQuery(query), saved?.sort);
  const folderQueue = () => {
    // Video and audiobook folders keep catalog sequence until the user sorts them.
    if ((isVideo || isBooks) && !sort.choice) return catalogFolderEntries(currentFolder).slice();
    return sort.choice && query.trim()
      ? entries.filter((entry) => !isAudioSnippet(entry)) : folderPlaybackEntries(currentFolder, sort);
  };
  const noun = isVideo ? 'video' : isBooks ? 'book' : 'song';
  const countOf = isBooks ? folderBookCount : folderCount;
  let entries;
  let currentTree = tree;
  let currentFolder = folder;
  onFolderSpaceDoubleClick(page, (event) => {
    if (currentFolder) onBack?.(event);
  });
  let directories = topFolders(currentTree, currentFolder, { isVideo, docked: Boolean(tileActions) });
  let searchRoots = currentFolder ? directories : currentTree.roots;
  const hitsFor = searchHits || ((text) => computerSearchHits(currentTree.entries, text));
  const foldersMatching = (text) => searchFolders(searchRoots, text, hitsFor(text));
  let searchingFolders = false;
  let lastSearchingFolders = false;
  let layout = normalizeComputerFolderLayout(folderLayout);
  const useThumbnails = isThumbnailFileView(fileView);
  const effectiveFolderLayout = () => layout === 'inline' && !useThumbnails ? 'compact' : layout;
  let detailHeader;
  let layoutSwitch;
  let headerRename;

  let back;
  let folderStar;
  let playFolder;
  let shuffleFolder;
  const syncShuffle = () => {
    if (!shuffleFolder || isBooks || !currentFolder) return;
    syncShuffleButton(shuffleFolder, folderScope(currentFolder), `Shuffling folder ${currentFolder.title}`, `Shuffle folder ${currentFolder.title}`);
  };
  if (currentFolder) {
    detailHeader = element(doc, 'div', 'computer-detail-header');
    back = button(doc, 'Back', onBack);
    const crumbs = element(doc, 'nav', 'computer-breadcrumbs');
    crumbs.setAttribute('aria-label', 'Folder path');
    const ancestors = [];
    for (let parent = currentFolder.parent; parent; parent = parent.parent) ancestors.unshift(parent);
    for (const part of [null, ...ancestors, currentFolder]) {
      if (part) crumbs.append(element(doc, 'span', 'computer-crumb-divider', '/'));
      const current = part === currentFolder;
      const name = part?.title || 'Folders';
      const crumb = current ? element(doc, 'span', 'computer-detail-title', name)
        : button(doc, name, () => goToFolder(part?.key));
      crumb.title = part?.path || name;
      if (current) {
        crumb.setAttribute('aria-current', 'location');
      } else crumb.dataset.heroAction = `crumb:${part?.key ?? ''}`;
      crumbs.append(crumb);
    }
    playFolder = button(doc, 'Play folder', () => play(
      folderQueue(), 0, kind === 'audiobooks' ? { resume: true } : undefined,
      isBooks ? undefined : folderScope(currentFolder), playFolder,
    ), true);
    shuffleFolder = button(doc, 'Shuffle', () => {
      if (isBooks) return;
      const list = folderQueue();
      if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, folderScope(currentFolder), shuffleFolder);
    });
    shuffleFolder.classList.add('computer-shuffle-btn');
    playFolder.disabled = shuffleFolder.disabled = !currentFolder.trackCount;
    // Audiobooks always play in order, so their folders have no Shuffle.
    shuffleFolder.hidden = isBooks;
    syncShuffle();
    folderStar = computerGroupStar(doc, catalogFolderEntries(currentFolder), currentFolder.title);
    detailHeader.append(back, crumbs);
    if (currentFolder.offline) detailHeader.append(offlineBadge(doc));
    if (!tileActions) {
      layoutSwitch = element(doc, 'div', 'computer-folder-layout-switch');
      layoutSwitch.setAttribute('role', 'group');
      layoutSwitch.setAttribute('aria-label', 'Subfolder layout');
      const svgNode = tag => doc.createElementNS?.('http://www.w3.org/2000/svg', tag) || doc.createElement(tag);
      for (const [mode, name, label, shape] of FOLDER_LAYOUTS) {
        const control = element(doc, 'button', 'computer-folder-layout-btn');
        control.type = 'button';
        control.dataset.folderLayout = mode;
        control.setAttribute('data-folder-layout', mode);
        control.dataset.heroAction = 'layout-' + mode;
        control.title = 'Folders: ' + name;
        control.setAttribute('aria-label', label);
        control.hidden = mode === 'inline' && !useThumbnails;
        const icon = svgNode('svg');
        icon.setAttribute('width', '15');
        icon.setAttribute('height', '15');
        icon.setAttribute('viewBox', '0 0 15 15');
        icon.setAttribute('aria-hidden', 'true');
        const path = svgNode('path');
        path.setAttribute('fill', 'currentColor');
        path.setAttribute('d', shape);
        icon.append(path);
        control.append(icon);
        let beforeClick;
        control.addEventListener('pointerdown', () => { beforeClick = screen.location(); });
        control.addEventListener('blur', () => { beforeClick = null; });
        control.addEventListener('click', () => {
          // List and Showcase use Compact without changing the saved grid preference.
          if (mode === effectiveFolderLayout()) return;
          screen.setFolderLayout(mode, beforeClick ?? screen.location());
          beforeClick = null;
          onFolderLayoutChange?.(layout);
        });
        layoutSwitch.append(control);
      }
      detailHeader.append(layoutSwitch);
    }
    detailHeader.append(playFolder, shuffleFolder, folderStar.button);
    computerEqControl(detailHeader, detailHeader, folderTarget(currentFolder));
    if (onRenameFolder) {
      headerRename = button(doc, 'Rename', (event) => {
        event.stopPropagation();
        openFolderRenamePopover(doc, headerRename, currentFolder, onRenameFolder, page);
      });
      headerRename.title = 'Set a custom display name for this folder';
      detailHeader.append(headerRename);
    }
    page.append(detailHeader);
  }
  host.append(page);

  const renameCardAction = onRenameFolder ? (at, ownerDoc) => {
    const btn = element(ownerDoc, 'button', 'computer-folder-rename');
    btn.type = 'button';
    btn.innerHTML = RENAME_ICON;
    const syncTitle = () => {
      const target = at.item;
      const label = `Rename ${target?.title || 'folder'}`;
      btn.setAttribute('aria-label', label);
      btn.title = 'Rename folder card (display name only)';
    };
    syncTitle();
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      openFolderRenamePopover(ownerDoc, btn, at.item.isFolder ? at.item.folder : at.item, onRenameFolder, page);
    });
    return btn;
  } : undefined;

  const sameFolder = (a, b) => a.key === b.key && a.title === b.title
    && a.offline === b.offline && a.error === b.error
    && a.artEntryId === b.artEntryId && (a.start === a.end) === (b.start === b.end)
    && countOf(a) === countOf(b)
    && (lastSearchingFolders === searchingFolders
      ? (!searchingFolders || a.parent?.path === b.parent?.path)
      : !a.parent?.path && !b.parent?.path);

  const describeFolder = directory => ({
    subtitle: searchingFolders ? directory.parent?.path : undefined,
    facts: directory.offline ? 'Not connected' : pluralCount(countOf(directory), noun),
  });

  function openDirectory(directory, index) {
    const origin = {
      part: 'folders', key: directory.key, index, filesTop: table.viewport.scrollTop,
      filesAnchor: showcase?.captureAnchor(),
      foldersTop: strip.hidden ? grid.position() : strip.scrollTop, sort: sort.choice,
      foldersScrollLeft: strip.scrollLeft,
    };
    const singleBook = isBooks && openBook ? singleBookInFolder(directory) : null;
    if (singleBook) return openBook(singleBook.entries[0], origin);
    return open('folder', directory.key, origin);
  }

  const grid = mountComputerCards(page, {
    label: 'Folders', loadImage, windowOptions, coverSource: folderCoverSource, overscan: 0,
    shuffleScope: folderScope,
    groupStar: catalogFolderEntries,
    eqTarget: folderTarget, cardAction: renameCardAction, sameItem: sameFolder,
    describe: describeFolder,
    onOpen: openDirectory,
    ...tileActions,
  });
  if (tileActions) {
    // Docked Music Folders: only the folder grid; typing filters it in place.
    const tiles = {
      ...grid,
      updateQuery(text, location, opts) {
        searchingFolders = Boolean(text.trim());
        const visible = searchingFolders ? foldersMatching(text) : directories;
        update(grid, visible, { ...location, top: location?.top ?? location?.foldersTop, part: 'folders' }, {
          part: 'folders', reuse: opts?.reuse ?? true,
        });
        lastSearchingFolders = searchingFolders;
        grid.viewport.hidden = !visible.length;
        syncFolderRename(page, headerRename, currentFolder, visible);
        tiles.empty = visible.length ? '' : empty('folders');
      },
      updateData(nextTree, text, location, opts) {
        currentTree = nextTree;
        directories = topFolders(currentTree, folder, { isVideo, docked: true });
        searchRoots = folder ? directories : currentTree.roots;
        tiles.updateQuery(text, location, opts);
      },
      destroy() { closeFolderRename(); releaseEqControl(page); grid.destroy(); page.remove(); },
    };
    tiles.updateQuery(query, saved, { reuse: false });
    return tiles;
  }
  const stripShell = element(doc, 'div', 'computer-folder-strip-shell');
  const strip = element(doc, 'div', 'computer-folder-strip');
  strip.setAttribute('role', 'region');
  strip.setAttribute('aria-label', 'Subfolders');
  const stripWindow = windowOptions?.win || doc.defaultView || globalThis;
  const stripEvents = new AbortController();
  const prev = stripNav('prev', 'Scroll subfolders left', '\u2039', -1);
  const next = stripNav('next', 'Scroll subfolders right', '\u203a', 1);
  stripShell.append(prev, strip, next);
  page.append(stripShell);
  strip.addEventListener('scroll', syncStripNav, { signal: stripEvents.signal });
  strip.addEventListener('wheel', event => {
    if (event.defaultPrevented || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const limit = strip.scrollWidth - strip.clientWidth;
    if (limit <= 0) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
    const next = Math.min(limit, Math.max(0, strip.scrollLeft + event.deltaY * unit));
    if (next === strip.scrollLeft) return;
    event.preventDefault();
    strip.scrollLeft = next;
    syncStripNav();
  }, { passive: false, signal: stripEvents.signal });
  const stripObserver = stripWindow.ResizeObserver && new stripWindow.ResizeObserver(syncStripNav);
  stripObserver?.observe(strip);

  function stripNav(direction, label, icon, sign) {
    const nav = element(doc, 'button', 'computer-folder-strip-nav is-' + direction, icon);
    nav.type = 'button';
    nav.title = label;
    nav.setAttribute('aria-label', label);
    nav.addEventListener('click', () => {
      const left = sign * strip.clientWidth * 0.75;
      if (strip.scrollBy) {
        const reduce = stripWindow.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        strip.scrollBy({ left, behavior: reduce ? 'instant' : 'smooth' });
      } else {
        strip.scrollLeft += left;
      }
      syncStripNav();
    }, { signal: stripEvents.signal });
    return nav;
  }

  function syncStripNav() {
    const overflow = !strip.hidden && strip.scrollWidth > strip.clientWidth + 1;
    const canPrev = overflow && strip.scrollLeft > 1;
    const canNext = overflow && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    // Disabling or hiding a focused button can immediately clear activeElement.
    const focused = doc.activeElement;
    prev.hidden = next.hidden = !overflow;
    prev.disabled = !canPrev;
    next.disabled = !canNext;
    if (focused === prev && !canPrev) {
      (canNext ? next : strip.querySelector?.('.computer-folder-chip'))?.focus({ preventScroll: true });
    } else if (focused === next && !canNext) {
      const last = strip.children[strip.children.length - 1];
      (canPrev ? prev : last?.querySelector?.('.computer-folder-chip'))?.focus({ preventScroll: true });
    }
  }

  const chips = new Map();
  let inlineFolders = [];

  function removeChip(key, entry) {
    stripObserver?.unobserve?.(entry.wrap);
    closeFolderRenameFor(entry.renameBtn);
    entry.indicator.dispose();
    releaseEqControl(entry.wrap);
    entry.wrap.remove();
    chips.delete(key);
  }

  function createChip(directory) {
    const wrap = element(doc, 'div', 'computer-folder-chip-wrap');
    const chip = element(doc, 'button', 'computer-folder-chip');
    chip.type = 'button';
    chip.dataset.folderKey = directory.key;
    const title = element(doc, 'span', 'computer-folder-chip-title');
    const count = element(doc, 'span', 'computer-folder-chip-count');
    chip.append(folderIcon(doc, 14), title, count);
    const actions = element(doc, 'div', 'computer-folder-chip-actions');
    const star = computerGroupStar(doc, catalogFolderEntries(directory), directory.title);
    actions.append(star.button);
    const entry = { wrap, chip, title, count, star, item: directory };
    entry.eq = computerEqControl(wrap, actions, folderTarget(directory), 'card');
    entry.renameBtn = renameCardAction?.(entry, doc);
    if (entry.renameBtn) actions.append(entry.renameBtn);
    wrap.append(chip, actions);
    attachCollectionDrag(chip, () => entry.item);
    chip.addEventListener('click', () => openDirectory(entry.item, entry.index));
    entry.indicator = bindShuffleIndicator(chip, chip, folderScope, () => entry.item);
    chips.set(directory.key, entry);
    stripObserver?.observe(wrap);
    return entry;
  }

  function renderChips(folders, location) {
    const hide = !folders?.length;
    if (hide && !stripEvents.signal.aborted && stripShell.contains(doc.activeElement)) {
      if (back && !back.hidden) back.focus({ preventScroll: true });
      else if (!table.viewport.hidden) table.focus?.(0);
    }
    stripShell.hidden = strip.hidden = hide;
    const keys = new Set(folders?.map(directory => directory.key));
    let removedFocusIndex;
    for (const [key, entry] of chips) {
      if (keys.has(key)) continue;
      if (!hide && entry.wrap.contains(doc.activeElement)) removedFocusIndex = entry.index;
      removeChip(key, entry);
    }
    folders?.forEach((directory, index) => {
      const existing = chips.get(directory.key);
      const entry = existing || createChip(directory);
      const { wrap, chip, title, count, renameBtn } = entry;
      entry.index = index;
      if (existing) {
        entry.item = directory;
        entry.star.update(catalogFolderEntries(directory), directory.title);
        entry.eq(folderTarget(directory));
        entry.indicator.sync();
        renameBtn?.setAttribute('aria-label', 'Rename ' + directory.title);
      }
      chip.title = directory.error || directory.path || directory.title;
      if (title.textContent !== directory.title) title.textContent = directory.title;
      const facts = describeFolder(directory).facts;
      if (count.textContent !== facts) count.textContent = facts;
      const disconnected = Boolean(directory.offline);
      wrap.classList.toggle('is-offline', disconnected);
      count.classList.toggle('computer-offline-badge', disconnected);
      count.classList.toggle('is-compact', disconnected);
      count.title = disconnected ? COMPUTER_OFFLINE_TOOLTIP : '';
      const next = strip.children[index];
      if (next !== wrap) {
        const focused = wrap.contains(doc.activeElement) ? doc.activeElement : null;
        strip.insertBefore(wrap, next || null);
        focused?.focus({ preventScroll: true });
      }
    });
    if (location?.foldersTop != null) strip.scrollTop = location.foldersTop;
    if (location?.foldersScrollLeft != null) strip.scrollLeft = location.foldersScrollLeft;
    if (removedFocusIndex != null) restoreFolderFocus(folders[Math.min(removedFocusIndex, folders.length - 1)].key);
    syncStripNav();
  }

  function focusedChipKey() {
    if (strip.hidden || !strip.contains(doc.activeElement)) return null;
    for (const [key, { wrap }] of chips) {
      if (wrap.contains(doc.activeElement)) return key;
    }
    return null;
  }

  function restoreFolderFocus(key) {
    if (inlineFolders.length) {
      if (table.revealFolderKey(key)) table.focusFolderKey(key);
    } else if (!grid.viewport.hidden) {
      if (grid.revealTile(key)) grid.focusTile(key);
    } else {
      const entry = chips.get(key);
      if (!entry) return;
      entry.chip.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      if (!entry.wrap.contains(doc.activeElement)) entry.chip.focus({ preventScroll: true });
    }
  }

  const onFilePlay = (index, entry, options, target) => openBook && !isAudioSnippet(entries[index])
    ? openBook(entries[index], { ...screen.location(), key: entries[index].id, index, part: 'files' })
    : playFolderRow(play, entries, index, currentFolder, options, isVideo || isBooks ? (sort.choice ? sort : null) : sort, target);
  const showcase = isVideo && fileView === 'showcase' ? mountFilmShowcase(page, {
    embedded: true, play, loadImage, offline, missing, empty, appState, onNavigate, onAddToPlaylist,
  }) : null;
  const table = showcase || (useThumbnails
    ? mountComputerFileGrid(page, {
      sortHost: detailHeader || null, sortBefore: layoutSwitch || playFolder || null,
      label: folder?.title || 'Folder files',
      folderCoverSource, onOpenFolder: openDirectory, folderCardAction: renameCardAction,
      folderGroupStar: catalogFolderEntries, folderEqTarget: folderTarget, folderShuffleScope: folderScope,
      describeFolder, sameFolder,
      viewMode: fileView,
      isVideo,
      videoTitleSource,
      currentId,
      technical,
      loadImage,
      windowOptions,
      offline, onOffline, missing, onMissing,
      sortColumns: sort.columns,
      allowDefaultSort: true,
      defaultSortLabel: 'Default order',
      onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
      onPlay: onFilePlay,
    })
    : mountComputerTable(page, {
      columns: tableColumns,
      onSort: sort.onSort, layout: isVideo ? 'videos' : 'songs',
      label: folder?.title || 'Folder files', currentId, technical, windowOptions, inlineHeader: true, offline, onOffline, missing, onMissing,
      // An audiobook file opens its book page, with Resume and chapters.
      onPlay: onFilePlay,
    }));
  if (detailHeader) tagDetailActions(detailHeader, 'heroAction', {
    back, play: playFolder, shuffle: shuffleFolder, star: folderStar.button, rename: headerRename,
  });
  const screen = {
    get alphaList() {
      if (!grid.viewport.hidden) return grid;
      if (!inlineFolders.length) return null;
      return {
        viewport: table.viewport, listItems: () => inlineFolders,
        scrollToIndex: table.scrollToIndex, topIndex: table.topIndex,
      };
    },
    setFolderLayout(next, location = screen.location()) {
      const normalized = normalizeComputerFolderLayout(next);
      if (normalized === layout) return;
      layout = normalized;
      screen.updateQuery(query, location);
    },
    hasFiles: () => Boolean(entries?.length),
    sortChoice: () => sort.choice,
    focus: () => back ? back.focus() : (grid.viewport.hidden ? table : grid).focus(0),
    captureAnchor(preferredKey) {
      const chipKey = focusedChipKey() ?? (chips.has(preferredKey) ? preferredKey : null);
      const row = table.focusedRow();
      const folderKey = chipKey ?? grid.focusedRow()?.key ?? (row?.part === 'folders' ? row.key : null);
      const preferred = preferredKey != null && inlineFolders.some(folder => folder.key === preferredKey)
        ? 'folder:' + preferredKey : preferredKey;
      const filesAnchor = !table.viewport.hidden ? table.captureAnchor?.(preferred) : null;
      const anchor = grid.viewport.hidden ? filesAnchor : grid.captureAnchor(preferredKey);
      return {
        ...anchor, filesAnchor,
        ...(folderKey != null ? { part: 'folders', key: folderKey } : null),
      };
    },
    revealEntry: table.revealEntry,
    markPlaying: table.markPlaying,
    get editingFilm() { return showcase?.editingFilm; },
    syncLookups: showcase?.syncLookups,
    syncShuffle() {
      syncShuffle();
      grid.syncShuffle();
      table.syncShuffle?.();
      for (const entry of chips.values()) entry.indicator.sync();
      syncStripNav();
    },
    markFavorites() {
      folderStar?.sync();
      for (const { star } of chips.values()) star.sync();
      grid.markFavorites();
      table.markFavorites();
      syncStripNav();
    },
    location() {
      const positions = {
        heroAction: detailHeader?.contains(doc.activeElement) ? doc.activeElement.dataset?.heroAction : undefined,
        foldersTop: strip.hidden ? grid.position() : strip.scrollTop,
        foldersScrollLeft: strip.scrollLeft,
        filesTop: table.viewport.scrollTop,
        filesAnchor: !table.viewport.hidden ? (table.captureAnchor?.() || null) : null,
        sort: sort.choice,
      };
      const row = grid.focusedRow();
      if (row) return { ...positions, ...row, part: 'folders' };
      const key = focusedChipKey();
      if (key != null) return { ...positions, part: 'folders', key };
      const file = table.focusedRow();
      return file ? { ...positions, part: 'files', ...file } : positions;
    },
    updateQuery(text, location, opts) {
      const hadFileFocus = currentFolder && (table.viewport.contains(doc.activeElement)
        || (restorePageFocus && location?.part === 'files'));
      const matches = entrySearch(text, { paths: true });
      const showcaseEntries = showcase && currentFolder ? catalogFolderEntries(currentFolder) : null;
      entries = showcaseEntries ?? currentFolder?.files ?? [];
      if (matches && showcaseEntries) {
        entries = entries.filter(matches);
      } else if (matches) {
        entries = [];
        const snippets = [];
        const all = currentFolder?.entries || currentTree.entries;
        const end = currentFolder?.end ?? all.length;
        for (let index = currentFolder?.start ?? 0; index < end; index++) {
          const entry = all[index];
          if (matches(entry)) (isAudioSnippet(entry) ? snippets : entries).push(entry);
        }
        entries = entries.concat(snippets);
      }
      query = text;
      if (sort) entries = sort.apply(entries);
      if (playFolder && shuffleFolder) {
        playFolder.disabled = shuffleFolder.disabled = sort?.choice && matches
          ? !entries.some((entry) => !isAudioSnippet(entry)) : !currentFolder.trackCount;
      }
      searchingFolders = Boolean(matches) && kind === 'music' && !currentFolder;
      const visible = searchingFolders ? foldersMatching(text) : matches && !showcaseEntries ? [] : directories;
      // A search with no hits still needs the folder strip and a clear empty state.
      const showFiles = Boolean(entries.length || showcaseEntries?.length);
      const mixed = Boolean(currentFolder && !searchingFolders && visible.length && showFiles);
      const effectiveLayout = effectiveFolderLayout();
      if (layoutSwitch) {
        layoutSwitch.hidden = !mixed;
        for (const control of layoutSwitch.children) {
          control.setAttribute('aria-pressed', String(control.dataset.folderLayout === effectiveLayout));
        }
      }
      const inline = mixed && effectiveLayout === 'inline';
      const compact = mixed && effectiveLayout === 'compact';
      const topCards = inline || compact ? [] : visible;
      grid.viewport.hidden = !topCards.length;
      if (!useThumbnails) table.viewport.hidden = !showFiles;
      const folderKey = location?.part === 'folders' ? location.key : null;
      const gridAnchor = !grid.viewport.hidden && location?.part !== 'files' ? location : null;
      update(grid, topCards, {
        top: location?.foldersTop ?? location?.top, part: 'folders',
        anchorKey: gridAnchor?.anchorKey, anchorOffset: gridAnchor?.anchorOffset, anchorExact: gridAnchor?.anchorExact,
      }, { part: 'folders', reuse: opts?.reuse ?? true });
      renderChips(compact ? visible : null, location);
      inlineFolders = inline ? visible : [];
      const fileAnchor = location?.filesAnchor ?? (location?.part === 'files'
        || (grid.viewport.hidden && location?.part !== 'folders') ? location : null);
      if (showcase) {
        const source = videoTitleSource?.();
        const movies = sortBy(entries.map(entry => showcaseMovie(entry, source)), movie => movie.title);
        showcase.update(movies, fileAnchor?.film || fileAnchor, { restoreFocus: restorePageFocus });
        // A view switch can carry a saved film as well as the focused row.
        // Rebuilding an existing Showcase has its own control focus rules.
        const fromRow = location?.part === 'files' && (!fileAnchor?.film || location.restorePageFocus);
        if (restorePageFocus && fromRow && location.key != null && showcase.location().key === location.key) {
          showcase.focus();
        }
      } else {
        // A recursive poster may have no row here. Never fall back to its carousel index.
        const missingFilm = fileAnchor?.film && !entries.some(entry => entry.id === fileAnchor.anchorKey);
        const anchor = missingFilm ? null : fileAnchor;
        update(table, entries, {
          top: location?.filesTop ?? location?.top, part: 'files',
          anchorKey: anchor?.anchorKey, anchorOffset: anchor?.anchorOffset, anchorExact: anchor?.anchorExact,
          ...(location?.part === 'files' && !missingFilm ? { key: location.key, index: location.index } : null),
        }, { part: 'files', table: true, sort: sort?.choice, leading: inlineFolders });
      }
      if (hadFileFocus && (table.viewport.hidden || (showcase && !showcase.captureAnchor()))) {
        if (compact) restoreFolderFocus(visible[0].key);
        else back.focus({ preventScroll: true });
      }
      // A different layout may have saved an unrelated pixel offset. Reveal
      // the actual folder after both virtual windows have finished drawing.
      if (folderKey != null) {
        const missing = restorePageFocus && location === saved && !visible.some(folder => folder.key === folderKey);
        const target = missing ? visible[0]?.key : folderKey;
        if (target != null) restoreFolderFocus(target);
        else back?.focus({ preventScroll: true });
      }
      syncFolderRename(page, headerRename, currentFolder, visible);
      lastSearchingFolders = searchingFolders;
      screen.empty = grid.viewport.hidden && table.viewport.hidden ? empty(currentFolder || matches ? `${noun}s` : 'folders') : '';
    },
    updateData(nextTree, text, location, opts) {
      currentTree = nextTree;
      if (opts && 'folder' in opts) {
        currentFolder = opts.folder;
        if (currentFolder) folderStar?.update(catalogFolderEntries(currentFolder), currentFolder.title);
      }
      directories = topFolders(currentTree, currentFolder, { isVideo, docked: false });
      searchRoots = currentFolder ? directories : currentTree.roots;
      screen.updateQuery(text, location, opts);
    },
    destroy() {
      stripEvents.abort();
      stripObserver?.disconnect();
      closeFolderRename();
      renderChips(null);
      releaseEqControl(page);
      grid.destroy();
      table.destroy();
      page.remove();
    },
  };
  screen.updateQuery(query, saved, { reuse: false });
  if (restorePageFocus && detailHeader) restoreDetailAction(detailHeader, 'heroAction', saved?.heroAction);
  return screen;
}

export function mountFolderSongs(host, folder, {
  loadImage, heroCover, play, currentId, technical, windowOptions, offline, onOffline, missing, onMissing, saved, openFolder,
  treeExpanded = null, onTreeChange,
}) {
  // Inline tree for the docked folder list. Video and audiobook folders stay
  // on the card browser (mountFolderBrowser) and do not use these rows.
  const scope = folderScope(folder);
  let entries = folder.files;
  const columns = trackColumns({ format: 'Mixed' });
  const sort = audioTableSort(columns, () => paint(list.viewport.scrollTop), saved?.sort);
  const playFolder = button(host.ownerDocument, 'Play folder', () => play(folderPlaybackEntries(folder, sort), 0, undefined, scope, playFolder), true);
  const shuffleFolder = button(host.ownerDocument, 'Shuffle', () => {
    const list = folderPlaybackEntries(folder, sort);
    if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, scope, shuffleFolder);
  });
  shuffleFolder.classList.add('computer-shuffle-btn');
  playFolder.disabled = shuffleFolder.disabled = !folder.trackCount;
  const syncShuffle = () => syncShuffleButton(shuffleFolder, scope, `Shuffling folder ${folder.title}`, `Shuffle folder ${folder.title}`);
  syncShuffle();
  const star = computerGroupStar(host.ownerDocument, catalogFolderEntries(folder), folder.title);
  const { page, cover, heroActions } = musicSongsPage(host, folder, {
    loadImage, heroCover, coverSource: folderCoverSource, actions: { play: playFolder, shuffle: shuffleFolder, star: star.button },
    eqTarget: folderTarget(folder),
    count: songs(folderCount(folder)),
  });
  const doc = host.ownerDocument;
  const controls = new Map();
  const reorderStatus = element(doc, 'span', 'sr-only');
  reorderStatus.setAttribute('role', 'status');
  reorderStatus.setAttribute('aria-live', 'polite');
  reorderStatus.setAttribute('aria-atomic', 'true');
  let announcementTimer;
  let hintTimer;

  function clearReorderHint() {
    clearTimeout(announcementTimer);
    clearTimeout(hintTimer);
    controls.get('custom')?.classList.remove('is-reorder-hint');
    reorderStatus.textContent = '';
  }

  function notifyReorderBlocked(parent) {
    const custom = controls.get('custom');
    if (!custom) return;
    clearReorderHint();
    if (parent === folder) {
      void custom.offsetWidth; // Restart both pulses even during an earlier hint.
      custom.classList.add('is-reorder-hint');
    }
    // Let the live region become empty before posting the same message again.
    announcementTimer = setTimeout(() => {
      reorderStatus.textContent = parent === folder ? 'Switch to Custom to reorder folders.'
        : `Open ${parent.title} and switch to Custom to reorder its subfolders.`;
    }, 50);
    hintTimer = setTimeout(clearReorderHint, 1200);
  }

  if (folder.children.size) {
    const group = element(doc, 'div', 'computer-folder-sort');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Sort subfolders');
    for (const [mode, label] of [['alpha', 'A\u2013Z'], ['year', 'Year'], ['custom', 'Custom']]) {
      const control = button(doc, label, () => {
        const { sort, yearDir } = folderOrder(folder.key);
        const flip = mode === 'year' && sort === 'year';
        setFolderOrder(folder.key, { sort: mode, yearDir: flip ? (yearDir === 'asc' ? 'desc' : 'asc') : yearDir });
        paint(0);
      });
      control.title = mode === 'custom' ? 'Drag sibling folders or use Alt+Up or Alt+Down to reorder'
        : 'Sort subfolders alphabetically';
      controls.set(mode, control);
      control.dataset.heroAction = `sort-${mode}`;
      heroActions[control.dataset.heroAction] = control;
      group.append(control);
    }
    group.append(reorderStatus);
    page.append(group);
  }

  function syncControls() {
    const { sort, yearDir } = folderOrder(folder.key);
    if (sort === 'custom' && controls.get('custom')?.getAttribute('aria-pressed') === 'false') clearReorderHint();
    for (const [mode, control] of controls) {
      control.setAttribute('aria-pressed', String(sort === mode));
      if (mode !== 'year') continue;
      const ascending = yearDir === 'asc';
      control.textContent = sort === mode ? (ascending ? 'Year \u2191' : 'Year \u2193') : 'Year';
      const direction = ascending ? 'oldest first' : 'newest first';
      control.title = 'Sort by year, ' + direction + (sort === mode ? '. Click to reverse' : '');
      control.setAttribute('aria-label', 'Year, ' + direction);
    }
  }

  function moveFolder(child, sibling, after) {
    const parent = child.parent;
    if (!parent || sibling?.parent !== parent || child === sibling) return;
    if (folderOrder(parent.key, { refresh: true }).sort !== 'custom') return notifyReorderBlocked(parent);
    const rows = sortChildFolders(parent);
    const at = rows.indexOf(sibling);
    if (at < 0 || !rows.includes(child)) return;
    const moved = reorderKeyedList(rows, row => row.key, [child.key], at + Number(after));
    if (!moved.changed) return;
    if (!setFolderOrder(parent.key, { order: moved.items.map(row => row.key) }, { requiredSort: 'custom' })) {
      if (folderOrder(parent.key).sort !== 'custom') notifyReorderBlocked(parent);
      return;
    }
    paint(list.viewport.scrollTop, child.key, true);
  }

  const list = mountComputerTable(page, {
    columns, onSort: sort.onSort, label: 'Folder songs', layout: 'panel-songs', tree: true,
    folderEntries: catalogFolderEntries, folderScope, moveFolder,
    changeYear(child, year) {
      setFolderOrder(child.key, { year });
      paint(list.viewport.scrollTop, child.key, true);
    },
    currentId, technical, windowOptions, inlineHeader: true, offline, onOffline, missing, onMissing,
    onPlay: (index, entry, options, target) => playFolderRow(play, entries, index, folder, options, sort, target),
  });
  const expanded = new Set();
  let manualTreeOverride = saved?.manualTreeOverride === true;
  function eachDescendant(visit) {
    const pending = [...(folder.children?.values?.() || [])];
    const seen = new Set([folder.key]);
    while (pending.length) {
      const node = pending.pop();
      if (seen.has(node.key)) continue;
      seen.add(node.key);
      visit(node);
      for (const child of node.children?.values?.() || []) pending.push(child);
    }
  }
  if (treeExpanded === 'all') eachDescendant((node) => expanded.add(node.key));
  else if (Array.isArray(treeExpanded)) {
    for (const key of treeExpanded) if (key != null) expanded.add(key);
  }

  function treeRows() {
    syncControls();
    const rows = [];
    const seen = new Set([folder.key]);
    const frame = (node, depth) => {
      const siblings = sortChildFolders(node);
      return { node, depth, siblings, mode: folderOrder(node.key).sort, index: 0 };
    };
    const stack = [frame(folder, 0)];
    while (stack.length) {
      const level = stack.at(-1);
      const { node, depth, siblings, mode, index: at } = level;
      const child = siblings[level.index++];
      if (!child) {
        stack.pop();
        if (node !== folder) {
          const files = sort.apply(node.files);
          files.forEach((entry, index) => rows.push({
            entry, index, depth, key: entry.id,
            action: (options, target) => playFolderRow(play, files, index, node, options, sort, target),
          }));
        }
        continue;
      }
      if (seen.has(child.key)) continue;
      seen.add(child.key);
      const index = rows.length;
      rows.push({
        key: child.key, folder: child, depth, expanded: expanded.has(child.key),
        year: effectiveFolderYear(child), mode, previous: siblings[at - 1], next: siblings[at + 1],
        facts: child.offline ? 'Not connected' : songs(folderCount(child)),
        action: () => openFolder?.(child, { key: child.key, index, top: list.viewport.scrollTop || 0 }),
        onToggle: () => toggleFolder(child.key),
      });
      if (expanded.has(child.key)) stack.push(frame(child, depth + 1));
    }
    return rows;
  }

  function paint(top, refocusKey, follow = false) {
    // No part on purpose: mountFolderSongs matches a saved place that also has
    // no part, which is how Back restores a short list a few pixels down.
    entries = sort.apply(folder.files);
    const place = { top: Number(top) || 0 };
    update(list, entries, place, { table: true, leading: treeRows(), sort: sort.choice });
    if (follow) list.revealFolder(refocusKey);
    onTreeChange?.();
    if (refocusKey == null) return;
    const stack = [...(list.viewport?.children || [])];
    while (stack.length) {
      const node = stack.pop();
      const names = typeof node?.className === 'string' ? node.className.split(' ') : [];
      if (names.includes('computer-folder-toggle') && (node.dataset?.folderKey === refocusKey
        || node.getAttribute?.('data-folder-key') === refocusKey)) {
        node.focus?.({ preventScroll: true });
        return;
      }
      if (node?.children?.length) stack.push(...node.children);
    }
  }

  function toggleFolder(key) {
    const collapsed = expanded.delete(key);
    if (!collapsed) expanded.add(key);
    manualTreeOverride = collapsed || !allExpanded();
    paint(list.viewport.scrollTop || 0, key);
  }

  function allExpanded() {
    let count = 0;
    let open = true;
    eachDescendant((node) => {
      count += 1;
      if (!expanded.has(node.key)) open = false;
    });
    return count > 0 && open;
  }

  function expandAll() {
    manualTreeOverride = false;
    let changed = false;
    eachDescendant((node) => {
      if (expanded.has(node.key)) return;
      expanded.add(node.key);
      changed = true;
    });
    if (changed) paint(list.viewport.scrollTop || 0);
    else onTreeChange?.();
  }

  function collapseAll() {
    manualTreeOverride = true;
    if (!expanded.size) {
      onTreeChange?.();
      return;
    }
    expanded.clear();
    paint(list.viewport.scrollTop || 0);
  }

  entries = sort.apply(folder.files);
  update(list, entries, saved, { table: true, leading: treeRows(), sort: sort.choice });
  return {
    ...list,
    sortChoice: () => sort.choice,
    syncShuffle,
    markFavorites() { star.sync(); list.markFavorites(); },
    heroActions,
    hasSubfolders: () => (folder.children?.size || 0) > 0,
    allExpanded,
    expandAll,
    collapseAll,
    expandedKeys: () => [...expanded],
    hasManualTreeOverride: () => manualTreeOverride,
    cover,
    destroy({ keepCover } = {}) {
      clearReorderHint();
      controls.clear();
      releaseEqControl(page);
      if (!keepCover) cover.dispose?.();
      list.destroy();
      page.remove();
    },
  };
}
