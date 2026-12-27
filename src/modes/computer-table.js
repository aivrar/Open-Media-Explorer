import { bindShuffleIndicator } from './computer-shuffle-indicator.js';
import { computerEqControl } from '../lib/eq-computer-controls.js';
import { folderTarget, itemTarget } from '../lib/eq-computer-pins.js';
import { bindVideoResume } from './computer-video-resume.js';
import { computerArtworkTile } from '../lib/artwork.js';
import {
  bitrateText, compareTracks, durationTooltip, entryDurationText, fileName, formatDetails, formatLabel, isAudioSnippet,
  sizeText, sortBy, trackNumber, videoQuality, videoTitle,
} from '../lib/computer-catalog.js';
import { COMPUTER_MISSING_TOOLTIP, COMPUTER_OFFLINE_TOOLTIP, reportOfflineComputerFolder } from '../lib/computer-play.js';
import {
  attachCollectionDrag, computerRowInsertionIndex, computerSelection, dragItemFromEntry,
  peekComputerDragPayload, watchComputerTable, writeComputerDrag,
} from '../lib/computer-selection.js';
import { computerFileStar, computerGroupStar } from './computer-star.js';
import { normalizeComputerTableColumns } from '../lib/computer-table-settings.js';
import { getState, saveSettings } from '../lib/state.js';
import { computerTableWheel, mountColumnPicker, mountComputerColumns } from './computer-columns.js';
import { mountComputerWindow } from './computer-window.js';

const ROW_HEIGHT = 36;
const HEADER_HEIGHT = 36;
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(doc, name) {
  return doc.createElementNS ? doc.createElementNS(SVG_NS, name) : doc.createElement(name);
}

// A test document has no HTMLElement.click, so Enter and Space run the action
// here. A real button already turns those keys into a click.
function pressButton(node, run) {
  node.addEventListener('keydown', (event) => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (typeof node.click === 'function') return;
    event.preventDefault();
    event.stopPropagation();
    run();
  });
}

function applyTreeDepth(node, depth) {
  const level = Number(depth) > 0 ? Number(depth) : 0;
  if (level > 0) {
    node.dataset.treeDepth = String(level);
    node.setAttribute('data-tree-depth', String(level));
    node.style?.setProperty?.('--computer-tree-depth', String(level));
    node.classList?.add?.('is-tree-child');
    return;
  }
  if (node.dataset) delete node.dataset.treeDepth;
  node.removeAttribute?.('data-tree-depth');
  node.style?.removeProperty?.('--computer-tree-depth');
  node.classList?.remove?.('is-tree-child');
}

function folderChevron(doc) {
  const svg = svgNode(doc, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = svgNode(doc, 'path');
  path.setAttribute('d', 'M4 2.5 L8.5 6 L4 9.5');
  svg.append(path);
  return svg;
}

const songTitle = (entry) => entry.title || fileName(entry);
const title = { name: 'Title', key: songTitle, wrap: true };
const artist = { name: 'Artist', key: (entry) => entry.artist, wrap: true };
const year = { name: 'Year', key: (entry) => entry.year, numeric: true };
const length = {
  name: 'Length', key: (entry) => entry.duration, numeric: true, text: entryDurationText, tooltip: durationTooltip,
};
const format = { name: 'Format', key: formatLabel, tooltip: formatDetails };

export const SONG_COLUMNS = [
  title, artist, { name: 'Album', key: (entry) => entry.album, wrap: true }, year, length, format,
];
const videoSize = { name: 'Size', key: (entry) => entry.size, numeric: true, text: (entry) => sizeText(entry.size) };
const videoHeight = { name: 'Quality', key: (entry) => entry.height, numeric: true, text: videoQuality };
export const VIDEO_COLUMNS = [
  { name: 'Title', key: (entry) => videoTitle(entry), wrap: true }, year, length, videoSize, videoHeight,
];

// Video columns whose titles follow the Video titles choice. titleSource is
// read on every call, so switching it only needs the rows drawn again.
export function videoColumns(titleSource) {
  if (!titleSource) return VIDEO_COLUMNS;
  const source = typeof titleSource === 'function' ? titleSource : () => titleSource;
  return [
    { ...VIDEO_COLUMNS[0], key: (entry) => videoTitle(entry, { titleSource: source() || 'metadata' }) },
    ...VIDEO_COLUMNS.slice(1),
  ];
}

const track = { name: 'Track', heading: '#', ariaLabel: 'Track number', numeric: true, sortKey: trackNumber, key: (entry) => entry.track };
export const AUDIO_COLUMNS = [track, ...SONG_COLUMNS];

const genre = { name: 'Genre', key: entry => entry.genre, wrap: true };
const bitrate = { name: 'Bitrate', key: entry => entry.bitrate, numeric: true, text: bitrateText };
const columnId = column => column.name.toLowerCase();

// Append optional fields to the sort registry so existing saved sort indices
// and each layout's custom renderers keep their original meaning.
export function tableColumnRegistry(defaults, video = false) {
  const optional = video ? [...VIDEO_COLUMNS, format] : [...AUDIO_COLUMNS, genre, videoSize, bitrate];
  return defaults.concat(optional.filter(field => !defaults.some(column => column.name === field.name)));
}

const tableGroups = { songs: 'audio', tracks: 'tracks', 'panel-songs': 'panel', playlist: 'playlist',
  videos: 'videos', episodes: 'episodes' };

// Sort copies so a table never changes the catalog or an already playing queue.
export function computerTableSort(columns, redraw, initial, {
  video = false, useRegistry = true, custom = false, getEntry = (item) => item,
} = {}) {
  const registry = useRegistry ? tableColumnRegistry(columns, video) : columns;
  let choice = initial ?? null;
  function apply(entries) {
    if (!choice) return entries;
    const column = registry[choice.column];
    if (!column) return entries;
    if (!video && column === track) {
      if (!entries.some((item) => trackNumber(getEntry(item)))) return entries;
      const songs = [];
      const snippets = [];
      for (const item of entries) (isAudioSnippet(getEntry(item)) ? snippets : songs).push(item);
      const sorted = songs.sort(choice.descending
        ? (a, b) => compareTracks(getEntry(b), getEntry(a))
        : (a, b) => compareTracks(getEntry(a), getEntry(b)));
      return sorted.concat(snippets);
    }
    const key = column.sortKey || column.key;
    if (!key) return entries;
    if (!video && useRegistry) {
      const songs = [];
      const snippets = [];
      for (const item of entries) (isAudioSnippet(getEntry(item)) ? snippets : songs).push(item);
      const sorted = sortBy(songs, (item) => key(getEntry(item)), { ...choice, numeric: column.numeric });
      return sorted.concat(snippets);
    }
    return sortBy(entries, (item) => key(getEntry(item)), { ...choice, numeric: column.numeric });
  }
  return {
    get choice() { return choice; },
    get columns() { return registry; },
    get grouped() { return !choice || (registry[choice.column] === track && !choice.descending); },
    setChoice(next) {
      choice = next ?? null;
      redraw();
    },
    reset() { choice = null; },
    apply,
    onSort(column) {
      if (custom && choice?.column === column && choice.descending) choice = null;
      else choice = { column, descending: column === choice?.column && !choice.descending };
      redraw();
    },
  };
}

export function audioTableSort(columns, redraw, initial) {
  return computerTableSort(columns, redraw, initial);
}

export function trackColumns(album) {
  return [
    track,
    title,
    ...(album.showTrackArtist ? [{ ...artist, sortKey: artist.key, key: (entry) => entry.artist === album.artist ? '' : entry.artist, empty: '' }] : []),
    ...(album.format === 'Mixed' ? [format] : []),
    length,
  ];
}

export function syncSelectionRemoval(button, listId) {
  const selection = computerSelection();
  const count = selection?.owns(listId) ? selection.size() : 0;
  button.hidden = count === 0;
  button.textContent = `Remove selected (${count})`;
  button.setAttribute('aria-label', button.textContent);
  return count;
}

// Favorites and playlists share list shortcuts. Only moving may fall back
// to the focused row. Removing always requires an explicit selection.
export function handleListKeydown(event, table, listId, remove, nudge) {
  const { target, key } = event;
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey
    || target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName)) return;
  if (target !== table.viewport && !table.viewport.contains?.(target)) return;
  const picked = computerSelection();
  if (!event.altKey && (key === 'Delete' || key === 'Backspace')) {
    if (event.repeat || !picked?.owns(listId)) return;
    event.preventDefault();
    event.stopPropagation();
    remove();
    return;
  }
  if (!event.altKey || (key !== 'ArrowUp' && key !== 'ArrowDown')) return;
  const keys = picked?.owns(listId) ? picked.keys() : [table.focusedRow()?.key].filter(id => id != null);
  if (!keys.length) return;
  event.preventDefault();
  event.stopPropagation();
  nudge(keys, key === 'ArrowUp' ? -1 : 1);
}

export function mountComputerTable(host, {
  columns: defaults, label, layout, columnGroup = tableGroups[layout], onSort, onPlay, currentId, technical, windowOptions, structured = layout === 'tracks',
  favoritable = layout !== 'chapters' && layout !== 'genres', rowFor, inlineHeader = false, offline, onOffline = reportOfflineComputerFolder,
  missing, onMissing,
  selectionListId, dragSource, reorderDrop, tree = false, folderEntries, folderScope, moveFolder, changeYear, selectionStarTitle, eqTarget,
}) {
  const doc = host.ownerDocument;
  const viewport = doc.createElement('div');
  viewport.className = `computer-viewport computer-table-scroll${inlineHeader ? ' computer-folder-table-scroll' : ''}`;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', label);
  const table = doc.createElement('table');
  table.className = `computer-table computer-table-${layout}${tree ? ' computer-folder-tree' : ''}`;
  table.setAttribute('aria-label', label);
  const thead = doc.createElement('thead');
  const header = doc.createElement('tr');
  header.setAttribute('aria-rowindex', '1');
  const registry = columnGroup ? tableColumnRegistry(defaults, ['videos', 'episodes'].includes(columnGroup)) : defaults;
  const appState = windowOptions?.appState || getState;
  const preferences = () => normalizeComputerTableColumns(appState()?.settings?.computerTableColumns);
  const ids = columnGroup && preferences()[columnGroup];
  const order = ['Grip', 'Track', 'Episode', 'Title', 'Artist', 'Album', 'Genre', 'Year', 'Start',
    'Length', 'Format', 'Size', 'Quality', 'Bitrate', 'Lists', 'Play', 'Actions'];
  const choices = columnGroup ? [...registry].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)) : defaults;
  const fixed = column => column.render || column.action;
  let columns = ids ? choices.filter(column => fixed(column) || ids.includes(columnId(column))) : defaults;
  const entryTitle = defaults.find(column => column.name === 'Title')?.key || songTitle;
  const wheel = computerTableWheel(viewport, header);
  let sizing, trackButton, headers, columnCount, currentSort;
  let generation = 0;
  const picker = columnGroup && mountColumnPicker(header, thead, choices, defaults, changeColumns, () => sizing.reset());
  function changeColumns(selected, reset) {
    const value = preferences();
    if (reset) delete value[columnGroup];
    else value[columnGroup] = selected.filter(column => !fixed(column)).map(columnId);
    sizing.destroy();
    columns = selected;
    generation++;
    buildHeader();
    top.cell.colSpan = bottom.cell.colSpan = columnCount;
    updateHeader(currentSort);
    windowed.update(data.length + leading.length);
    if (appState === getState) saveSettings({ computerTableColumns: value });
    else (appState().settings ||= {}).computerTableColumns = value;
  }
  function buildHeader() {
    columnCount = columns.length + Number(favoritable);
    header.replaceChildren();
    trackButton = null;
    if (favoritable) {
      const th = doc.createElement('th');
      th.className = 'computer-star-column';
      th.setAttribute('scope', 'col');
      th.setAttribute('aria-label', 'Favorite');
      header.append(th);
    }
    headers = columns.map(column => {
      const th = doc.createElement('th');
      th.setAttribute('scope', 'col');
      th.dataset.column = column.name.toLowerCase();
      if (column.ariaLabel) th.setAttribute('aria-label', column.ariaLabel);
      const heading = column.heading ?? column.name;
      if (onSort && !column.action && column.sortable !== false) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = heading;
        if (column.ariaLabel) button.setAttribute('aria-label', column.ariaLabel);
        if (column === track) trackButton = button;
        const sort = () => {
          if (button.disabled) return;
          onSort(registry.indexOf(column));
          if (inlineHeader && button.isConnected) button.focus({ preventScroll: true });
        };
        pressButton(button, sort);
        button.addEventListener('click', sort);
        th.append(button);
      } else th.textContent = heading;
      header.append(th);
      return th;
    });
    picker?.attach(headers.at(-1), columns);
    sizing = mountComputerColumns({
      picker: columnGroup, onWidth: wheel,
      table, viewport, headers, columns, layout, tree, favoritable, sortable: Boolean(onSort), eq: !reorderDrop, technical,
    });
  }
  buildHeader();
  if (inlineHeader) header.className = 'computer-inline-header';
  else {
    thead.append(header);
    table.append(thead);
  }

  function spacer() {
    const row = doc.createElement('tr');
    row.className = 'computer-spacer';
    row.setAttribute('aria-hidden', 'true');
    const cell = doc.createElement('td');
    cell.colSpan = columnCount;
    row.append(cell);
    return { row, cell };
  }

  const body = doc.createElement('tbody');
  const top = spacer();
  const bottom = spacer();
  body.append(top.row, bottom.row);
  table.append(body);
  viewport.append(table);
  host.append(viewport);
  const dropLine = reorderDrop ? doc.createElement('div') : null;
  if (dropLine) {
    dropLine.className = 'computer-drop-line';
    dropLine.setAttribute('aria-hidden', 'true');
    viewport.className = `${viewport.className} computer-reorder-host`;
    viewport.append(dropLine);
  }
  let data = [];
  let leading = [];
  let hideDropLine = () => {};
  const dropListeners = dropLine ? new AbortController() : null;
  if (dropListeners) {
    const options = { signal: dropListeners.signal };
    const win = windowOptions?.win || doc.defaultView;
    const cancel = windowOptions?.cancelFrame || win?.cancelAnimationFrame?.bind(win);
    const request = cancel && (windowOptions?.requestFrame || win?.requestAnimationFrame?.bind(win));
    let frame = null;
    let pointer = null;
    function stopScroll() {
      if (frame !== null) cancel(frame);
      frame = null;
    }
    hideDropLine = () => {
      stopScroll();
      pointer = null;
      viewport.classList.remove('is-drag-scrolling');
      dropLine.className = 'computer-drop-line';
    };

    function bounds() {
      const rect = viewport.getBoundingClientRect?.();
      const head = thead.getBoundingClientRect?.();
      const height = head?.height || 0;
      const start = (rect?.top ?? 0) + (viewport.clientTop || 0);
      const bottom = start + viewport.clientHeight;
      return { start, top: Math.max(start, head?.bottom ?? start + height), bottom, height };
    }

    // During scrolling the original drag target may have been recycled. Use
    // the virtual row stride for frames between native dragover events.
    function insertion(y, { start, top, height }, row) {
      while (row && row !== viewport && row !== thead && row.tagName !== 'TR') row = row.parentElement;
      const index = row?.tagName === 'TR' && row.dataset.index != null ? Number(row.dataset.index) : null;
      if (index != null) {
        const rect = row.getBoundingClientRect?.();
        if (!rect?.height || !Number.isFinite(y) || (y >= rect.top && y < rect.bottom)) {
          return { toIndex: computerRowInsertionIndex(row, y), index };
        }
      }
      const offset = viewport.scrollTop;
      let toIndex = data.length;
      if (row === thead || row === header || y <= top) {
        toIndex = Math.floor((offset + top - start - height) / ROW_HEIGHT);
      } else if (Number.isFinite(y - start)) {
        const rowOffset = (offset + y - start - height) / ROW_HEIGHT;
        toIndex = Math.round(rowOffset);
        if (rowOffset >= 0 && rowOffset < data.length) {
          return { toIndex, index: Math.floor(rowOffset) };
        }
      }
      return { toIndex: Math.max(0, Math.min(data.length, toIndex)) };
    }
    function showInsertion({ toIndex }, { start, top, height }) {
      const offset = viewport.scrollTop;
      const line = Math.max(top - start, height + toIndex * ROW_HEIGHT - offset);
      dropLine.style.top = `${offset + Math.min(line, viewport.clientHeight - 1)}px`;
      dropLine.className = 'computer-drop-line is-visible';
      dropLine.setAttribute('data-drop-index', String(toIndex));
    }

    function autoScroll(area, advance) {
      const { y, move } = pointer;
      const zone = Math.min(48, (area.bottom - area.top) / 2);
      const up = y - area.top;
      const down = area.bottom - y;
      const distance = Math.max(0, Math.min(up, down));
      const limit = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      if (!(y >= area.start && y < area.bottom && distance < zone && limit > 0)) return stopScroll();
      const direction = up < down ? -1 : 1;
      const speed = Math.ceil(16 * (1 - distance / zone));
      const before = viewport.scrollTop;
      if (direction < 0 ? before <= 0 : before >= limit) return stopScroll();
      if (advance) {
        viewport.scrollTop = Math.max(0, Math.min(limit, before + speed * direction));
        if (move) {
          const updated = bounds();
          showInsertion(insertion(y, updated), updated);
        }
        if (viewport.scrollTop === before) return stopScroll();
        if (direction < 0 ? viewport.scrollTop <= 0 : viewport.scrollTop >= limit) return stopScroll();
      }
      if (request && frame === null) frame = request(tick);
    }
    function tick() {
      frame = null;
      if (pointer) autoScroll(bounds(), true);
    }

    function handleReorder(event) {
      const payload = reorderDrop.read?.(event) || peekComputerDragPayload();
      const move = reorderDrop.accepts(payload);
      const y = event.clientY;
      if (!move && (event.type === 'drop' || !reorderDrop.acceptsCopy?.(event))) return hideDropLine();
      if (event.type !== 'drop') viewport.classList.add('is-drag-scrolling');
      const area = bounds();
      if (move) {
        event.preventDefault();
        event.stopPropagation();
        const place = insertion(y, area, event.target);
        if (event.type === 'drop') {
          hideDropLine();
          const target = place.index == null ? null : rowAt(place.index);
          const key = target?.key ?? target?.entry?.id;
          if (!target || !payload.items.some((item) => item?.key === key)) reorderDrop.onDrop(payload, place.toIndex);
          if (layout === 'playlist' && doc.activeElement === doc.body
            && computerSelection()?.owns(selectionListToken())) viewport.focus?.({ preventScroll: true });
          return;
        }
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        if (layout === 'playlist') viewport.classList.add('is-reordering');
        showInsertion(place, area);
      } else {
        // Copy drops append through the playlist view and have no insertion line.
        dropLine.className = 'computer-drop-line';
      }
      pointer = { y, move };
      autoScroll(area, !request);
    }
    viewport.addEventListener('dragenter', handleReorder, options);
    viewport.addEventListener('dragover', handleReorder, options);
    viewport.addEventListener('drop', handleReorder, options);
    viewport.addEventListener('dragleave', (event) => {
      if (!event.relatedTarget || !viewport.contains(event.relatedTarget)) hideDropLine();
    }, options);
    viewport.addEventListener('scroll', () => {
      if (!pointer?.move) return;
      const area = bounds();
      showInsertion(insertion(pointer.y, area), area);
    }, { ...options, passive: true });
    if (layout === 'playlist') {
      viewport.addEventListener('pointermove', () => viewport.classList.remove('is-reordering'), options);
    }
    doc.addEventListener?.('drop', hideDropLine, { ...options, capture: true });
    doc.addEventListener?.('dragend', hideDropLine, { ...options, capture: true });
    win?.addEventListener?.('blur', hideDropLine, options);
  }
  const tableToken = Symbol(label);
  function isMediaRow(row) {
    const entry = row?.entry;
    if (!entry || row.folder || row.heading || row.header) return false;
    // A saved list member can be arranged or removed while its file is offline.
    if (reorderDrop && entry.id != null) return true;
    if (entry.error || entry.missing || missing?.(entry) || entry.offline || offline?.(entry)) return false;
    return (entry.kind === 'audio' || entry.kind === 'video') && entry.id != null;
  }
  function selectionListToken() {
    const value = typeof selectionListId === 'function' ? selectionListId() : selectionListId;
    return value || tableToken;
  }
  function fileSelection() {
    const keys = [];
    const itemsByKey = new Map();
    for (let index = 0; index < leading.length + data.length; index += 1) {
      const row = rowAt(index);
      if (!isMediaRow(row)) continue;
      const key = row.key ?? row.entry.id;
      keys.push(key);
      itemsByKey.set(key, dragItemFromEntry(row.entry, key));
    }
    return { keys, itemsByKey };
  }
  function selectMedia(event, key) {
    const selection = computerSelection();
    if (!selection || key == null) return false;
    const toggle = Boolean(event.ctrlKey || event.metaKey);
    const range = Boolean(event.shiftKey) && !toggle;
    if (!toggle && !range) return false;
    const { keys, itemsByKey } = fileSelection();
    if (!keys.includes(key)) return false;
    selection.click({
      listId: selectionListToken(),
      key,
      orderedKeys: keys,
      toggle,
      range,
      item: itemsByKey.get(key),
      itemsByKey,
    });
    return true;
  }
  function markMulti({ node, key, star, starTitle }) {
    const selection = computerSelection();
    const token = selectionListToken();
    const on = Boolean(key != null && selection?.has(key, token));
    if (star && selectionStarTitle) star.title = selection?.owns(token) ? selectionStarTitle : starTitle;
    node.classList?.toggle?.('is-multi-selected', on);
    if (on) node.setAttribute('aria-selected', 'true');
    else node.removeAttribute('aria-selected');
  }
  function refreshMulti() {
    windowed.forEachRow((row) => { if (row.item) markMulti(row); });
  }
  const unwatchMulti = watchComputerTable(refreshMulti);
  function rowAt(index) {
    if (index < leading.length) return leading[index];
    const offset = index - leading.length;
    if (rowFor) return rowFor(data[offset], offset);
    return structured ? data[offset] : { entry: data[offset], index: offset };
  }

  // A row item may decide for itself with isCurrent (book chapters do).
  function mark({ node, item, entry }) {
    const playing = item?.isCurrent ? Boolean(item.isCurrent())
      : Boolean(entry && currentId() === `computer:${entry.id}`);
    node.classList.toggle('is-playing', playing);
    if (playing) node.setAttribute('aria-current', 'true');
    else node.removeAttribute('aria-current');
  }

  function buildFileRow(item) {
    const node = doc.createElement('tr');
    const star = favoritable ? computerFileStar(node, item.favoriteEntry || item.entry, entryTitle(item.entry)) : null;
    if (star) {
      const cell = doc.createElement('td');
      cell.className = 'computer-star-column';
      cell.append(star.button);
      node.append(cell);
    }
    let action;
    const cells = columns.map((column) => {
      const cell = doc.createElement('td');
      cell.dataset.column = column.name.toLowerCase();
      node.append(cell);
      if (column.action) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'btn computer-row-play';
        button.textContent = 'Play';
        button.tabIndex = -1;
        button.addEventListener('click', () => action());
        cell.append(button);
        return { cell, button };
      }
      if (column.render) {
        return { cell, custom: true };
      }
      if (!column.wrap) return { cell };
      const label = doc.createElement('span');
      label.className = 'computer-cell-wrap';
      cell.append(label);
      return { cell, label };
    });

    const title = eqTarget ? cells[0] : cells[columns.findIndex(column => column.name === 'Title')];
    // Playlist editing reserves its row controls and drop zone for reordering.
    const updateEq = title && !reorderDrop ? computerEqControl(node, title.cell, null, 'row') : null;
    let openOnClick;
    let lastClickAt = 0;
    let boundKey = null;
    let boundDrag = null;
    const isInteractiveChild = (target) => {
      let current = target;
      while (current) {
        if (current.tagName === 'BUTTON' || current.tagName === 'INPUT' || current.tagName === 'SELECT'
          || current.tagName === 'TEXTAREA' || current.tagName === 'A') return true;
        current = current.parentElement;
      }
      return false;
    };
    node.draggable = true;
    node.addEventListener('mousedown', (event) => {
      if (isInteractiveChild(event.target)) return;
      if (event.shiftKey || event.ctrlKey || event.metaKey) event.preventDefault?.();
    });
    node.addEventListener('dragstart', (event) => {
      if (isInteractiveChild(event.target)) {
        event.preventDefault?.();
        return;
      }
      if (boundKey == null || !boundDrag?.ref) return;
      const selection = computerSelection();
      const items = selection?.has(boundKey, selectionListToken()) ? selection.items() : [boundDrag];
      if (!items.length) return;
      // Do not let the virtual window restore pointer focus to a recycled row.
      if (layout === 'playlist' && body.contains(doc.activeElement)) doc.activeElement.blur?.();
      event.stopPropagation?.();
      const described = typeof dragSource === 'function' ? dragSource() : null;
      const payload = { kind: 'tracks', items, count: items.length };
      if (described && typeof described === 'object') {
        const keys = typeof described.keys === 'function' ? described.keys(items) : items.map((item) => item.key);
        payload.source = {
          list: described.list,
          ...(described.playlistId ? { playlistId: described.playlistId } : {}),
          keys: Array.isArray(keys) ? keys : items.map((item) => item.key),
        };
      }
      writeComputerDrag(event, payload);
    });
    node.addEventListener('click', (event) => {
      if (isInteractiveChild(event.target)) return;
      if ((event.detail ?? 1) > 1) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey) {
        if (selectMedia(event, boundKey)) {
          node.focus?.({ preventScroll: true });
          event.preventDefault?.();
          return;
        }
      }
      lastClickAt = Date.now();
      action();
    });
    node.addEventListener('dblclick', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (openOnClick || isInteractiveChild(event.target)) return;
      // Avoid double-triggering after a real single-click; still honor standalone synthetic dblclick.
      if (lastClickAt && (Date.now() - lastClickAt) <= 500) return;
      action();
    });
    node.addEventListener('keydown', (event) => {
      if (event.target !== node || event.key !== 'Enter' || event.repeat) return;
      event.preventDefault();
      action();
    });
    return {
      node, star: star?.button, starTitle: star?.button.title, syncStar: star?.sync,
      bind(item, index) {
        const { entry } = item;
        const disconnected = entry.offline || offline?.(entry);
        const gone = entry.missing || missing?.(entry);
        const unavailable = disconnected || (gone && !selectionListId);
        const error = disconnected ? COMPUTER_OFFLINE_TOOLTIP : gone ? (selectionListId ? 'Not found' : COMPUTER_MISSING_TOOLTIP) : entry.error;
        const play = (options, target = node) => item.action ? item.action(options, target) : onPlay(item.index, entry, options, target);
        action = () => {
          // Playback (including the row Play button) is never a Shift anchor.
          if (boundDrag) computerSelection()?.clear();
          if (disconnected) return onOffline(node);
          if (gone && onMissing) return onMissing(node);
          return play(entry.kind === 'video' ? { startAt: 0 } : undefined);
        };
        openOnClick = item.openOnClick;
        this.key = item.key ?? entry.id;
        node.dataset.rowIdentity = String(item.key ?? entry.playlistKey ?? entry.id ?? '');
        boundKey = this.key;
        boundDrag = isMediaRow(item) ? dragItemFromEntry(entry, this.key) : null;
        node.draggable = Boolean(boundDrag);
        this.item = item;
        this.entry = item.markPlaying === false ? null : entry;
        markMulti(this);
        node.classList.toggle('has-error', Boolean(error));
        node.title = error || '';
        mark(this);
        this.reindex = (next) => node.setAttribute('aria-rowindex', next + (inlineHeader ? 1 : 2));
        this.reindex(index);
        if (Number.isInteger(item.index) && item.index >= 0) {
          node.dataset.index = String(item.index);
          node.setAttribute('data-index', String(item.index));
        }
        star?.update(item.favoriteEntry || entry, entryTitle(entry));
        columns.forEach((column, columnIndex) => {
          const { cell, button, label, custom } = cells[columnIndex];
          if (custom) {
            column.render(cell, entry, item.index);
            return;
          }
          if (button) {
            button.setAttribute('aria-label', `Play ${entryTitle(entry) || videoTitle(entry)}`);
            button.title = unavailable ? error : '';
            return;
          }
          const value = column.text ? column.text(entry, technical()) : column.key(entry);
          const text = String(value ?? (column.empty ?? '\u2014')) || (column.empty ?? '\u2014');
          if (!label) {
            cell.textContent = text;
            const tooltip = column.tooltip?.(entry) || value;
            cell.title = unavailable ? error : tooltip ? String(tooltip) : '';
            return;
          }
          label.textContent = text;
          label.title = unavailable ? error : text;
          if (column.name === 'Title' && (gone || entry.error)) {
            const title = doc.createElement('span');
            if (gone) {
              title.className = 'computer-missing-title';
              const status = doc.createElement('span');
              status.className = 'computer-quiet';
              status.textContent = disconnected ? 'Not connected' : 'Not found';
              status.title = error;
              title.append(label, status);
            } else {
              title.className = 'computer-error-title';
              title.append(computerArtworkTile(doc, text || videoTitle(entry)), label);
            }
            cell.replaceChildren(title);
          } else if (label.parentElement !== cell) cell.replaceChildren(label);
        });
        updateEq?.(eqTarget ? eqTarget(entry)
          : entry.id && ['audio', 'video'].includes(entry.kind) ? itemTarget(entry) : null);
        this.dispose = !error ? bindVideoResume(title?.cell, entry, play, { row: node }) : undefined;
        applyTreeDepth(node, item.depth || 0);
      },
    };
  }

  function controlTarget(event, node) {
    let current = event?.target;
    while (current && current !== node) {
      if (current.tagName === 'BUTTON' || current.tagName === 'INPUT') return true;
      current = current.parentElement;
    }
    return false;
  }

  // Keep the collection payload for playlists. Only a drag originating in
  // this tree can also be interpreted as a move between sibling folders.
  let draggedFolder;
  let dropRow;
  function clearFolderDrop() {
    if (dropRow) delete dropRow.dataset.folderDrop;
    dropRow = null;
  }

  function buildFolderRow() {
    const node = doc.createElement('tr');
    node.className = 'computer-directory-row';
    const star = favoritable && folderEntries ? computerGroupStar(doc, [], 'folder') : null;
    if (star) {
      const favorite = doc.createElement('td');
      favorite.className = 'computer-star-column';
      favorite.append(star.button);
      node.append(favorite);
    }
    const cell = doc.createElement('td');
    cell.colSpan = columnCount - Number(Boolean(star));
    const name = doc.createElement('div');
    name.className = 'computer-directory-name';
    const toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'computer-folder-toggle';
    toggle.tabIndex = -1;
    const chevron = doc.createElement('span');
    chevron.className = 'computer-folder-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.append(folderChevron(doc));
    const icon = doc.createElement('span');
    icon.className = 'computer-folder-mark';
    icon.setAttribute('aria-hidden', 'true');
    toggle.append(chevron, icon);
    const open = doc.createElement('button');
    open.type = 'button';
    open.className = 'computer-folder-open';
    open.tabIndex = -1;
    const title = doc.createElement('span');
    title.className = 'computer-cell-wrap';
    open.append(title);
    const facts = doc.createElement('span');
    facts.className = 'computer-quiet';
    const badge = doc.createElement('button');
    badge.className = 'computer-folder-year';
    badge.type = 'button';
    const editor = doc.createElement('input');
    editor.className = 'computer-folder-year-input';
    editor.inputMode = 'numeric';
    editor.maxLength = 4;
    editor.pattern = '[12][0-9]{3}';
    editor.title = 'Enter a year from 1000 to 2999 or clear to use track tags. Enter saves, Escape cancels.';
    editor.hidden = true;
    let row;
    function move(down) {
      const target = down ? row.next : row.previous;
      if (target && viewport.contains(node)) moveFolder(row.folder, target, down);
    }
    const arrows = [false, true].map(down => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'computer-folder-move';
      button.textContent = down ? '\u2193' : '\u2191';
      button.addEventListener('click', event => {
        event.stopPropagation();
        move(down);
      });
      return button;
    });
    name.append(toggle, open, badge, editor, facts, ...arrows);
    cell.append(name);
    node.append(cell);

    let action;
    let onToggle;
    let disconnected;
    const updateEq = computerEqControl(node, name, null, 'row');
    let folderRef = null;
    attachCollectionDrag(node, () => folderRef);
    const folderType = 'application/x-worldmedia-folder-order';
    node.addEventListener('dragstart', event => {
      if (event.defaultPrevented || !event.dataTransfer || !folderRef?.parent || !viewport.contains(node)) return;
      clearFolderDrop();
      draggedFolder = folderRef;
      event.dataTransfer.setData(folderType, 'move');
    });
    node.addEventListener('dragend', () => {
      draggedFolder = null;
      clearFolderDrop();
    });
    function folderDrop(event) {
      // playlist-drop prevents the browser default in capture for every
      // internal Computer drop. The folder type identifies our own drag.
      if (!draggedFolder || draggedFolder === folderRef || draggedFolder.parent !== folderRef.parent || !viewport.contains(node)
          || !Array.from(event.dataTransfer?.types || []).includes(folderType)) return;
      clearFolderDrop();
      // Accept sibling drops in every sort so a release delivers a drop event.
      // Only Custom shows an insertion marker, and moveFolder guards the write.
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'drop') {
        const child = draggedFolder;
        draggedFolder = null;
        moveFolder(child, folderRef, dropsAfter(event));
        return;
      }
      event.dataTransfer.dropEffect = row.mode === 'custom' ? 'move' : 'copy';
      if (row.mode === 'custom') {
        dropRow = node;
        node.dataset.folderDrop = dropsAfter(event) ? 'after' : 'before';
      }
    }
    function dropsAfter(event) {
      const rect = node.getBoundingClientRect();
      return event.clientY >= rect.top + rect.height / 2;
    }
    node.addEventListener('dragover', folderDrop);
    node.addEventListener('drop', folderDrop);
    node.addEventListener('dragleave', event => {
      if (dropRow === node && !node.contains(event.relatedTarget)) clearFolderDrop();
    });

    function closeEditor() {
      editor.hidden = true;
      badge.hidden = false;
      node.draggable = true;
    }
    badge.addEventListener('click', event => {
      event.stopPropagation();
      node.draggable = false;
      badge.hidden = true;
      editor.value = String(row.year ?? '');
      editor.hidden = false;
      editor.focus();
      editor.select?.();
    });
    editor.addEventListener('dragstart', event => event.stopPropagation());
    editor.addEventListener('blur', closeEditor);
    editor.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      const value = editor.value;
      if (event.key === 'Enter' && value && !/^[12]\d{3}$/.test(value)) {
        editor.reportValidity?.();
        return;
      }
      closeEditor();
      badge.focus({ preventScroll: true });
      if (event.key === 'Enter') changeYear(folderRef, value ? Number(value) : null);
    });
    const drill = () => action?.();
    const fold = () => onToggle?.();
    toggle.addEventListener('click', (event) => {
      event.stopPropagation?.();
      fold();
    });
    pressButton(toggle, fold);
    open.addEventListener('click', (event) => {
      event.stopPropagation?.();
      drill();
    });
    pressButton(open, drill);
    node.addEventListener('click', (event) => {
      if (controlTarget(event, node)) return;
      drill();
    });
    node.addEventListener('dblclick', (event) => {
      if (controlTarget(event, node)) return;
      if (disconnected) onOffline(node);
    });
    node.addEventListener('keydown', (event) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
          && !event.defaultPrevented && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        if (row.mode !== 'custom' && !row.previous && !row.next) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) move(event.key === 'ArrowDown');
        return;
      }
      if (event.target !== node || event.key !== 'Enter' || event.repeat) return;
      event.preventDefault();
      drill();
    });
    return {
      node,
      star: star?.button, syncStar: star?.sync,
      folderToggle: toggle,
      folderOpen: open,
      folderYear: badge,
      folderMoves: arrows,
      bind(item) {
        const { folder, year, mode } = item;
        row = item;
        closeEditor();
        delete node.dataset.folderDrop;
        badge.textContent = year == null ? '+ Year' : String(year);
        badge.classList.toggle('is-empty', year == null && mode !== 'year');
        badge.title = 'Edit year for ' + folder.title + '. Clear to use track tags.';
        badge.setAttribute('aria-label', badge.textContent + ', edit year for ' + folder.title);
        editor.setAttribute('aria-label', 'Year for ' + folder.title);
        arrows.forEach((button, index) => {
          button.hidden = mode !== 'custom';
          button.disabled = !(index ? row.next : row.previous);
          button.title = 'Move ' + folder.title + (index ? ' down (Alt+Down)' : ' up (Alt+Up)');
          button.setAttribute('aria-label', button.title);
        });
        if (mode === 'custom') node.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
        else node.removeAttribute('aria-keyshortcuts');
        const depth = Number(item.depth) > 0 ? Number(item.depth) : 0;
        disconnected = folder.offline;
        action = item.action;
        onToggle = item.onToggle;
        folderRef = item.folder || null;
        if (folderScope) {
          this.dispose?.();
          this.dispose = bindShuffleIndicator(toggle, open, folderScope, () => folderRef).dispose;
        }
        star?.update(folderEntries(folder), folder.title);
        updateEq(folderTarget(folder));
        this.key = item.key;
        const expanded = item.expanded === true;
        const classes = ['computer-directory-row'];
        if (depth > 0) classes.push('is-tree-child');
        if (expanded) classes.push('is-expanded');
        node.className = classes.join(' ');
        applyTreeDepth(node, depth);
        node.classList?.toggle?.('is-expanded', expanded);
        node.title = disconnected ? COMPUTER_OFFLINE_TOOLTIP : folder.path;
        const foldLabel = expanded ? 'Collapse folder' : 'Expand folder';
        toggle.dataset.folderKey = folder.key;
        toggle.setAttribute('data-folder-key', folder.key);
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggle.setAttribute('aria-label', foldLabel);
        toggle.title = foldLabel;
        title.textContent = folder.title;
        title.title = disconnected ? COMPUTER_OFFLINE_TOOLTIP : folder.title;
        open.setAttribute('aria-label', `Open ${folder.title}`);
        open.title = disconnected ? COMPUTER_OFFLINE_TOOLTIP : folder.title;
        facts.textContent = item.facts;
      },
    };
  }

  function updateHeader(sort) {
    sizing.update(data.length + leading.length, rowAt);
    table.setAttribute('aria-rowcount', data.length + leading.length + Number(!inlineHeader));
    if (trackButton) {
      const numbered = row => trackNumber(row.entry ?? row) > 0;
      trackButton.disabled = !data.some(numbered) && !leading.some(numbered);
      trackButton.title = trackButton.disabled ? 'No track numbers in this list' : '';
    }
    headers.forEach((th, index) => {
      if (sort?.column === registry.indexOf(columns[index]) && !(columns[index] === track && trackButton?.disabled)) {
        th.setAttribute('aria-sort', sort.descending ? 'descending' : 'ascending');
      } else th.removeAttribute('aria-sort');
    });
  }

  const windowed = mountComputerWindow(viewport, body, {
    ...windowOptions,
    stride: ROW_HEIGHT,
    headerHeight: inlineHeader ? 0 : HEADER_HEIGHT,
    endMarker: bottom.row,
    canFocus: (index) => !rowAt(index).heading && !rowAt(index).header,
    indexOfKey(key) {
      const before = leading.findIndex((item) => item.key === key);
      if (before >= 0) return before;
      const index = data.findIndex((item) => (structured ? item.key ?? item.entry?.id : item.key ?? item.id) === key);
      return index < 0 ? index : index + leading.length;
    },
    placeWindow({ start, end, total, step }) {
      top.cell.style.height = `${start * step}px`;
      bottom.cell.style.height = `${total - end * step}px`;
    },
    rowKind(index) {
      const item = rowAt(index);
      if (item.header) return;
      return generation + (item.entry ? 'file' : item.heading ? 'heading' : 'folder');
    },
    makeRow(index, recycled) {
      const item = rowAt(index);
      if (item.entry) {
        const row = recycled || buildFileRow(item);
        // A virtual row can be reused for a different file during the flash.
        if (recycled && row.node.classList.contains('is-play-rejected')) {
          row.node.classList.remove('is-play-rejected');
          row.node.querySelector?.('.computer-row-play')?.classList.remove('is-play-rejected');
        }
        row.bind(item, index);
        return row;
      }
      if (item.header) {
        header.setAttribute('aria-rowindex', index + 1);
        return { node: header, focusable: false };
      }
      if (item.heading) {
        const node = recycled?.node || doc.createElement('tr');
        if (!recycled) {
          node.className = 'computer-disc';
          const cell = doc.createElement('th');
          cell.colSpan = columnCount;
          node.append(cell);
        }
        node.setAttribute('aria-rowindex', index + (inlineHeader ? 1 : 2));
        const cell = node.children[0];
        cell.textContent = item.heading;
        if (layout === 'panel-songs') cell.title = item.heading;
        return recycled || { node, focusable: false };
      }
      const row = recycled || buildFolderRow();
      row.node.setAttribute('aria-rowindex', index + (inlineHeader ? 1 : 2));
      row.bind(item);
      return row;
    },
  });

  return {
    viewport,
    hideDropLine,
    position: windowed.position,
    captureAnchor: windowed.captureAnchor,
    focusedRow: windowed.focusedRow,
    focus: windowed.focus,
    // For the A-Z index (computer-alpha-scrubber.js): data rows only, so the
    // inline header and folder rows above them are skipped.
    listItems: () => data,
    scrollToIndex: (index) => windowed.scrollToIndex(index + leading.length),
    revealFolder(key) {
      return windowed.revealIndex(leading.findIndex(row => row.folder?.key === key));
    },
    // Shows the row of the file with this id (the playing one, for the
    // player bar's Show in Computer), centred if it was out of view.
    revealEntry(id, rowKey) {
      const nested = leading.findIndex((row) => row.entry?.id === id && (rowKey == null || row.key === rowKey));
      if (nested >= 0) return windowed.revealIndex(nested, true);
      const index = data.findIndex((item) => (item?.entry ?? item)?.id === id
        && (rowKey == null || item.key === rowKey));
      return index >= 0 && windowed.revealIndex(index + leading.length, true);
    },
    topIndex(top) {
      const index = windowed.topIndex(top);
      return index < 0 ? -1 : Math.max(0, index - leading.length);
    },
    update(next, sort, scrollTop, restoreFocus, before = [], reuse = false) {
      data = next;
      leading = before;
      if (inlineHeader) {
        const firstFile = tree ? before.findIndex((row) => row.entry) : -1;
        if (firstFile >= 0 || data.length) {
          const at = firstFile >= 0 ? firstFile : before.length;
          leading = [...before.slice(0, at), { header: true }, ...before.slice(at)];
        }
      }
      const selection = computerSelection();
      if (selection?.owns(selectionListToken())) {
        const { keys, itemsByKey } = fileSelection();
        selection.reconcile(keys, itemsByKey);
      }
      currentSort = sort;
      const focusedHeader = inlineHeader && header.contains(doc.activeElement) ? doc.activeElement : null;
      updateHeader(sort);
      const indices = reuse && new Map(next.map((entry, index) => [entry, index]));
      windowed.update(data.length + leading.length, scrollTop, restoreFocus, indices ? (row) => indices.get(row.entry) : undefined);
      if (focusedHeader && focusedHeader.isConnected && doc.activeElement !== focusedHeader) {
        focusedHeader.focus?.({ preventScroll: true });
      }
    },
    markFavorites() { windowed.forEachRow(({ syncStar }) => syncStar?.()); },
    markPlaying() {
      windowed.forEachRow((row) => { if (row.item) mark(row); });
    },
    destroy() {
      picker?.destroy();
      wheel(0);
      sizing.destroy();
      hideDropLine();
      draggedFolder = null;
      clearFolderDrop();
      dropListeners?.abort();
      unwatchMulti();
      const selection = computerSelection();
      if (selection?.owns(selectionListToken())) selection.clear();
      windowed.destroy();
      viewport.remove();
    },
  };
}
