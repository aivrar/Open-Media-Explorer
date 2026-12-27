import { itemTarget } from '../lib/eq-computer-pins.js';
import {
  computerItemId, durationTooltip, entryDurationText, episodeCode, episodeTitle, fileName,
  formatLabel, isAudioSnippet, sizeText, videoQuality, videoTitle,
} from '../lib/computer-catalog.js';
import { reportOfflineComputerFolder } from '../lib/computer-play.js';
import {
  computerSelection, dragItemFromEntry, peekComputerDragPayload, watchComputerTable, writeComputerDrag,
} from '../lib/computer-selection.js';
import { mountComputerCards } from './computer-albums.js';

export const COMPUTER_FILE_VIEWS = [
  ['list', 'List', 'List view'],
  ['grid', 'Grid', 'Thumbnails view'],
  ['large', 'Large', 'Large thumbnails view'],
];

export const isThumbnailFileView = (view) => view === 'grid' || view === 'large';

let nextGridToken = 0;

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function fileTitle(entry, { isVideo, videoTitleSource, episodes }) {
  if (episodes) return episodeTitle(entry, { titleSource: videoTitleSource?.() || 'metadata' }) || videoTitle(entry, { titleSource: videoTitleSource?.() || 'metadata' });
  if (isVideo || entry.kind === 'video') return videoTitle(entry, { titleSource: videoTitleSource?.() || 'metadata' });
  return entry.title || fileName(entry);
}

function hasFileArtwork(entry) {
  if (!entry || entry.error) return false;
  if (entry.missing && !entry.offline) return false;
  return Boolean(entry.art || entry.has_cover || entry.kind === 'video');
}

function describeFileEntry(entry, { isVideo = false, episodes = false, technical = false } = {}) {
  const video = isVideo || entry.kind === 'video';
  if (video) {
    const lead = episodes ? episodeCode(entry) : entry.year;
    const subtitle = [lead, entryDurationText(entry), sizeText(entry.size)].filter(Boolean).join(' \u00b7 ');
    const badges = [
      videoQuality(entry, technical),
      entry.missing && (entry.offline ? 'Not connected' : 'Not found'),
    ].filter(Boolean);
    return {
      subtitle,
      subtitleTooltip: durationTooltip(entry) || subtitle,
      badges,
    };
  }
  const subtitle = [entry.artist, entry.album].filter(Boolean).join(' \u00b7 ');
  const facts = [
    entry.year,
    entryDurationText(entry),
    entry.missing ? (entry.offline ? 'Not connected' : 'Not found') : (entry.savedFormat || formatLabel(entry)),
  ].filter(Boolean).join(' \u00b7 ');
  return {
    subtitle,
    facts,
    factsTooltip: durationTooltip(entry) || facts,
  };
}

export function fileCardItem(entry, {
  isVideo = false, videoTitleSource, episodes = false, technical = false, actionVersion = '',
} = {}) {
  const title = fileTitle(entry, { isVideo, videoTitleSource, episodes });
  const key = entry.id;
  const desc = describeFileEntry(entry, { isVideo, episodes, technical });
  return {
    key,
    title,
    artEntryId: hasFileArtwork(entry) ? entry.id : '',
    artError: entry.error || '',
    error: entry.missing ? (entry.offline ? 'Folder not connected' : 'Not found') : entry.error || '',
    path: entry.rel || '',
    desc,
    actionVersion,
    entry,
  };
}

function sameFileCard(a, b) {
  if (a.key !== b.key || a.title !== b.title || a.artEntryId !== b.artEntryId
    || a.artError !== b.artError || a.error !== b.error || a.entry !== b.entry
    || a.actionVersion !== b.actionVersion) return false;
  const da = a.desc;
  const db = b.desc;
  return da.subtitle === db.subtitle && da.facts === db.facts
    && (da.badges || []).join('|') === (db.badges || []).join('|');
}

function rawEntryId(current) {
  if (typeof current !== 'string' || !current) return '';
  return current.startsWith('computer:') ? current.slice('computer:'.length) : current;
}

/**
 * Virtualized thumbnail grid for individual Computer files (videos, music,
 * audiobooks, favorites, episodes) with a synced sort bar, multi-selection,
 * drag-and-drop, and full card parity.
 */
export function mountComputerFileGrid(host, {
  label, viewMode = 'grid', isVideo = false, episodes = false, videoTitleSource,
  currentId, technical, loadImage, windowOptions, offline, onOffline = reportOfflineComputerFolder, missing, onMissing,
  onPlay, sortColumns, onSort, allowDefaultSort = false, defaultSortLabel = 'Default order',
  sortHost = null, sortBefore = null,
  selectionListId, selectionStarTitle, dragSource, reorderDrop, cardAction, actionVersionOf,
  folderCoverSource, onOpenFolder, folderCardAction, folderGroupStar, folderEqTarget, folderShuffleScope, describeFolder, sameFolder,
}) {
  const doc = host.ownerDocument;
  const isLarge = viewMode === 'large';
  const defaultListId = `file-grid:${++nextGridToken}`;
  const listToken = () => (typeof selectionListId === 'function' ? selectionListId() : selectionListId || defaultListId);
  const wrap = element(doc, 'div', 'computer-file-grid-wrap');
  let rawEntries = [];
  let folderItems = [];
  let currentSort = null;
  let bar = null;
  let sortSelect = null;
  let sortDirBtn = null;

  const sortableCols = (sortColumns || [])
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => column && !column.action && column.sortable !== false && (column.sortKey || column.key));

  if (onSort && sortableCols.length) {
    bar = element(doc, 'div', 'computer-file-sort-bar');
    const lbl = element(doc, 'span', 'computer-file-sort-label computer-quiet', 'Sort');
    sortSelect = element(doc, 'select', 'computer-file-sort-select');
    sortSelect.setAttribute('aria-label', `Sort ${label.toLowerCase()} by`);
    if (allowDefaultSort) {
      const opt = element(doc, 'option', '', defaultSortLabel);
      opt.value = '';
      sortSelect.append(opt);
    }
    for (const { column, index } of sortableCols) {
      const opt = element(doc, 'option', '', column.name);
      opt.value = String(index);
      sortSelect.append(opt);
    }
    sortDirBtn = element(doc, 'button', 'btn computer-file-sort-dir', '\u2191');
    sortDirBtn.type = 'button';
    sortDirBtn.setAttribute('aria-label', 'Sort ascending');
    sortDirBtn.title = 'Toggle sort direction';
    sortSelect.addEventListener('change', () => {
      if (sortSelect.value === '') {
        onSort(null, false);
        return;
      }
      onSort(Number(sortSelect.value), false);
    });
    sortDirBtn.addEventListener('click', () => {
      if (sortDirBtn.disabled) return;
      const column = currentSort?.column ?? sortableCols[0]?.index;
      if (column == null) return;
      onSort(column, !currentSort?.descending);
    });
    bar.append(lbl, sortSelect, sortDirBtn);
    if (sortHost) {
      bar.classList.add('is-inline');
      bar.hidden = true;
      if (sortBefore && sortBefore.parentNode === sortHost) sortHost.insertBefore(bar, sortBefore);
      else sortHost.append(bar);
    } else {
      wrap.append(bar);
    }
  }

  function syncSortBar(sort) {
    currentSort = sort || null;
    if (!sortSelect || !sortDirBtn) return;
    if (sort && sortableCols.some(({ index }) => index === sort.column)) {
      sortSelect.value = String(sort.column);
      sortDirBtn.disabled = false;
      const desc = Boolean(sort.descending);
      sortDirBtn.textContent = desc ? '\u2193' : '\u2191';
      sortDirBtn.setAttribute('aria-label', desc ? 'Sorted descending (click for ascending)' : 'Sorted ascending (click for descending)');
      sortDirBtn.title = desc ? 'Descending (click to flip)' : 'Ascending (click to flip)';
    } else if (allowDefaultSort) {
      sortSelect.value = '';
      sortDirBtn.disabled = true;
      sortDirBtn.textContent = '\u2191';
      sortDirBtn.setAttribute('aria-label', defaultSortLabel);
      sortDirBtn.title = defaultSortLabel;
    } else if (sortableCols.length) {
      sortSelect.value = String(sortableCols[0].index);
      sortDirBtn.disabled = false;
      sortDirBtn.textContent = '\u2191';
      sortDirBtn.setAttribute('aria-label', 'Sorted ascending (click for descending)');
      sortDirBtn.title = 'Ascending (click to flip)';
    }
  }

  function isSelectableEntry(entry) {
    if (!entry) return false;
    // A saved list member can be arranged or removed while its file is offline or a snippet.
    if (reorderDrop && entry.id != null) return true;
    if (isAudioSnippet(entry) || entry.error || entry.missing || missing?.(entry) || entry.offline || offline?.(entry)) return false;
    return (entry.kind === 'audio' || entry.kind === 'video') && entry.id != null;
  }

  function selectableItems() {
    const keys = [];
    const itemsByKey = new Map();
    for (const entry of rawEntries) {
      if (!isSelectableEntry(entry)) continue;
      const dragItem = dragItemFromEntry(entry, entry.id);
      if (!dragItem) continue;
      keys.push(entry.id);
      itemsByKey.set(entry.id, dragItem);
    }
    return { keys, itemsByKey };
  }

  function selectCard(event, card) {
    if (card.isFolder) return false;
    const { key } = card;
    const selection = computerSelection();
    if (!selection) return false;
    const { keys, itemsByKey } = selectableItems();
    const item = itemsByKey.get(key);
    if (!item) return false;
    selection.click({
      listId: listToken(),
      key,
      orderedKeys: keys,
      toggle: Boolean(event.ctrlKey || event.metaKey),
      range: Boolean(event.shiftKey),
      item,
      itemsByKey,
    });
    return true;
  }

  const extraHeight = cardAction ? 30 : 0;
  const width = isVideo ? (isLarge ? 240 : 176) : (isLarge ? 224 : 164);
  const height = (isVideo ? (isLarge ? 272 : 214) : (isLarge ? 308 : 244)) + extraHeight;
  const cardClass = `computer-file-grid${isVideo ? ' computer-file-grid-video' : ''}${isLarge ? ' computer-file-grid-large' : ''}`;

  const cards = mountComputerCards(wrap, {
    label,
    width,
    height,
    large: isLarge,
    cardClass,
    loadImage,
    windowOptions,
    offline, missing,
    starTitle: selectionStarTitle,
    describe: (item) => item.desc,
    coverSource: (item) => item.isFolder ? folderCoverSource?.(item.folder) : undefined,
    fileEntry: (item) => item.isFolder ? null : item.entry,
    shuffleScope: folderShuffleScope && (item => item.isFolder ? folderShuffleScope(item.folder) : null),
    groupStar: folderGroupStar && (item => item.isFolder ? folderGroupStar(item.folder) : null),
    cardAction: (at, doc) => at.item.isFolder ? folderCardAction?.(at, doc) : cardAction?.(at, doc),
    eqTarget: (item) => {
      if (item.isFolder) return folderEqTarget?.(item.folder);
      return item.entry && !item.entry.missing && !missing?.(item.entry) && ['audio', 'video'].includes(item.entry.kind)
        ? itemTarget(item.entry, item.title) : null;
    },
    multiSelected: (item) => !item.isFolder && Boolean(computerSelection()?.has(item.key, listToken())),
    playing: (item) => !item.isFolder && Boolean(currentId?.()) && computerItemId(item.entry) === currentId(),
    sameItem(a, b) {
      if (Boolean(a.isFolder) !== Boolean(b.isFolder)) return false;
      return a.isFolder ? Boolean(sameFolder?.(a.folder, b.folder)) : sameFileCard(a, b);
    },
    onDragStart(event, item) {
      const entry = item.entry;
      const single = isSelectableEntry(entry) ? dragItemFromEntry(entry, item.key) : null;
      if (!single) {
        event.preventDefault?.();
        return;
      }
      const selection = computerSelection();
      const token = listToken();
      const items = selection?.has(item.key, token) ? selection.items() : [single];
      const sourceMeta = dragSource?.(items);
      const source = sourceMeta ? {
        ...sourceMeta,
        keys: typeof sourceMeta.keys === 'function' ? sourceMeta.keys(items) : items.map((entryItem) => entryItem.key),
      } : undefined;
      event.stopPropagation?.();
      writeComputerDrag(event, { kind: 'tracks', items, count: items.length, ...(source && { source }) });
    },
    onOpen(item, index, event) {
      if (item.isFolder) {
        computerSelection()?.clear();
        return onOpenFolder?.(item.folder, index);
      }
      if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) {
        if (selectCard(event, item)) {
          event.preventDefault?.();
          return;
        }
      }
      computerSelection()?.clear();
      const entry = item.entry;
      if (entry.offline || offline?.(entry)) return onOffline?.(event?.currentTarget);
      if (onMissing && (entry.missing || missing?.(entry))) return onMissing(event?.currentTarget);
      const fileIndex = index - folderItems.length;
      return onPlay?.(fileIndex, entry, entry.kind === 'video' ? { startAt: 0 } : undefined, event?.currentTarget);
    },
    onResume(item, options, target) {
      computerSelection()?.clear();
      const entry = item.entry;
      if (entry.offline || offline?.(entry)) return onOffline?.(target);
      if (onMissing && (entry.missing || missing?.(entry))) return onMissing(target);
      const index = rawEntries.indexOf(entry);
      return onPlay?.(index >= 0 ? index : 0, entry, options, target);
    },
  });

  const unwatchSelection = watchComputerTable(() => cards.markSelection());

  const reorderController = reorderDrop ? new AbortController() : null;
  if (reorderDrop && reorderController) {
    const readDrag = (event) => reorderDrop.read?.(event) || peekComputerDragPayload();
    const onFolder = event => event.target?.closest?.('.computer-folder-card, .is-folder-card');
    const dropIndexFor = (event) => {
      const wrapper = event.target?.closest?.('.computer-file-card');
      if (!wrapper) return rawEntries.length;
      const card = wrapper.querySelector?.('.computer-album-card');
      const key = card?.dataset?.key ?? wrapper.dataset?.key;
      let index = rawEntries.findIndex(entry => entry.id === key);
      if (index < 0) {
        // The virtual row index includes both overscan and leading folders.
        const row = Number(wrapper.dataset?.index);
        if (Number.isInteger(row)) index = row - folderItems.length;
        else {
          const files = [...cards.viewport.querySelectorAll('.computer-file-card:not(.computer-folder-card)')];
          const position = files.indexOf(wrapper);
          if (position < 0) return rawEntries.length;
          index = Math.max(0, cards.topIndex() - folderItems.length) + position;
        }
      }
      const rect = wrapper.getBoundingClientRect?.();
      if (rect?.width > 0 && event.clientX > rect.left + rect.width / 2) index++;
      return Math.max(0, Math.min(rawEntries.length, index));
    };
    cards.viewport.addEventListener('dragover', (event) => {
      if (onFolder(event)) return;
      const payload = readDrag(event);
      if (!reorderDrop.accepts?.(payload)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    }, { signal: reorderController.signal });
    cards.viewport.addEventListener('drop', (event) => {
      if (onFolder(event)) return;
      const payload = readDrag(event);
      if (!reorderDrop.accepts?.(payload)) return;
      event.preventDefault();
      event.stopPropagation?.();
      reorderDrop.onDrop?.(payload, dropIndexFor(event));
    }, { signal: reorderController.signal });
  }

  host.append(wrap);

  function setHidden(hidden) {
    if (bar && sortHost) bar.hidden = Boolean(hidden) || !rawEntries.length;
    wrap.hidden = Boolean(hidden);
    cards.viewport.hidden = Boolean(hidden);
  }

  return {
    container: wrap,
    viewport: cards.viewport,
    setHidden,
    position: cards.position,
    captureAnchor: cards.captureAnchor,
    focus: cards.focus,
    focusTile: cards.focusTile,
    anchorTile: cards.anchorTile,
    focusFolderKey: key => cards.focusTile('folder:' + key),
    revealFolderKey: key => cards.revealTile('folder:' + key),
    focusedRow() {
      const row = cards.focusedRow();
      if (!row) return null;
      const folder = folderItems[row.index];
      return folder ? { ...row, part: 'folders', key: folder.folderKey }
        : { ...row, index: row.index - folderItems.length };
    },
    listItems: () => rawEntries,
    scrollToIndex: cards.scrollToIndex,
    topIndex: cards.topIndex,
    revealEntry(id) {
      const target = rawEntryId(id);
      if (!target || folderItems.some(item => item.key === target)) return false;
      return cards.revealTile(target);
    },
    syncShuffle: cards.syncShuffle,
    markPlaying: cards.markPlaying,
    markFavorites: cards.markFavorites,
    update(entries, sort, top, restoreFocus, leadingFolders = []) {
      const list = Array.isArray(entries) ? entries : [];
      rawEntries = list.map((row) => (row?.entry ? row.entry : row)).filter((entry) => entry && !entry.heading && !entry.header);
      const selection = computerSelection();
      if (selection?.owns(listToken())) {
        const { keys, itemsByKey } = selectableItems();
        selection.reconcile(keys, itemsByKey);
      }
      syncSortBar(sort);
      const tech = Boolean(technical?.());
      folderItems = leadingFolders.map(folder => ({
        isFolder: true,
        key: 'folder:' + folder.key,
        folderKey: folder.key,
        folder,
        title: folder.title,
        artEntryId: folder.artEntryId,
        artError: folder.error || '',
        error: folder.error || (folder.offline ? 'Folder not connected' : ''),
        path: folder.path || '',
        desc: describeFolder?.(folder) || {},
      }));
      const fileItems = rawEntries.map((entry) => fileCardItem(missing?.(entry) ? { ...entry, missing: true } : entry, {
        isVideo,
        videoTitleSource,
        episodes,
        technical: tech,
        actionVersion: actionVersionOf ? actionVersionOf(entry) : '',
      }));
      const items = [...folderItems, ...fileItems];
      setHidden(!items.length);
      cards.update(items, top, restoreFocus, { reuse: true });
    },
    destroy() {
      reorderController?.abort();
      unwatchSelection();
      const selection = computerSelection();
      if (selection?.owns(listToken())) selection.clear();
      cards.destroy();
      bar?.remove();
      wrap.remove();
    },
  };
}
