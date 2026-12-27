/**
 * The open Computer session playlist: rename, lock, import, export, and the track list.
 */

import {
  computerFileFormat, entryDurationText, fileName, formatLabel, normalizeCatalogKey, sizeText, totalDurationText, trackNumber, videoTitle,
} from '../lib/computer-catalog.js';
import { pickSmartPlaylist, smartPlaylistMatches, smartPlaylistPool } from '../lib/computer-smart-playlist.js';
import { computerSelection } from '../lib/computer-selection.js';
import { computerTableSort, handleListKeydown, mountComputerTable, syncSelectionRemoval } from './computer-table.js';

const LOCK_OFF = 'Session playlist (clears on close) -- click lock to save';
const LOCK_ON = 'Saved playlist (persists across restarts) -- click to make session-only';

function element(doc, tag, className, text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function svgIcon(doc, paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS ? doc.createElementNS(ns, 'svg') : doc.createElement('svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = doc.createElementNS ? doc.createElementNS(ns, 'path') : doc.createElement('path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function formatStart(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function smartBuilder(doc, source, submit) {
  const root = element(doc, 'section', 'computer-smart-playlist');
  root.setAttribute('aria-label', 'Smart Playlist');
  function button(text, run) {
    const node = element(doc, 'button', 'btn', text);
    node.type = 'button';
    node.addEventListener('click', run);
    return node;
  }
  function input(type, label) {
    const node = element(doc, 'input');
    node.type = type;
    node.setAttribute('aria-label', label);
    return node;
  }
  function segments(label, options, change) {
    const group = element(doc, 'div', 'computer-smart-segments');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = options.map(([value, text], index) => {
      const node = button(text, () => {
        buttons.forEach(other => other.setAttribute('aria-pressed', String(node === other)));
        change(value);
      });
      node.setAttribute('aria-pressed', String(!index));
      group.append(node);
      return node;
    });
    return group;
  }

  let mediaType = 'music';
  let pool, matches, draft;
  const heading = element(doc, 'div', 'computer-smart-row');
  const favorite = input('checkbox', 'Favorites only');
  const label = element(doc, 'label');
  label.append(favorite, element(doc, 'span', '', 'Favorites only'));
  favorite.addEventListener('change', refresh);
  heading.append(element(doc, 'strong', '', 'Smart Playlist'), segments('Playlist media type', [
    ['music', 'Music'], ['videos', 'Videos'], ['audiobooks', 'Audiobooks'], ['all', 'All'],
  ], value => {
    if (mediaType === value) return;
    mediaType = value;
    artists.clear();
    genres.clear();
    setMode(mode);
    refresh();
  }), label);
  const filters = element(doc, 'div', 'computer-smart-filters');
  function filter(name) {
    const selected = new Map();
    const section = element(doc, 'div', 'computer-smart-filter');
    const bar = element(doc, 'div', 'computer-smart-row');
    const clearButton = button('Clear', () => {
      clear();
      draw();
      summarize();
      search.focus();
    });
    clearButton.setAttribute('aria-label', 'Clear ' + name);
    bar.append(element(doc, 'strong', '', name), clearButton);
    const search = input('search', 'Filter ' + name);
    search.placeholder = 'Filter ' + name.toLowerCase();
    const list = element(doc, 'div', 'computer-smart-options');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', name);
    section.append(bar, search, list);
    filters.append(section);
    let options = new Map();
    function clear() {
      selected.clear();
      search.value = '';
    }
    function draw() {
      clearButton.hidden = !selected.size;
      const focused = list.contains(doc.activeElement) ? doc.activeElement.dataset?.facet : undefined;
      list.replaceChildren();
      list.scrollTop = 0;
      const query = normalizeCatalogKey(search.value.trim());
      // Keep a narrowed-out selection visible and removable without broadening the query.
      const unavailable = Array.from(selected, ([key, name]) => ({ key, name, count: 0 }))
        .filter(option => !options.has(option.key));
      const visible = [...options.values(), ...unavailable].filter(option => option.key.includes(query));
      let offset = 0;
      function more() {
        const batch = visible.slice(offset, offset + 100);
        for (const option of batch) {
          const row = element(doc, 'label');
          const check = input('checkbox', option.name);
          check.dataset.facet = option.key;
          check.setAttribute('aria-description', option.count + ' available');
          check.checked = selected.has(option.key);
          check.addEventListener('change', () => {
            if (check.checked) selected.set(option.key, option.name);
            else selected.delete(option.key);
            if (!option.count) draw();
            clearButton.hidden = !selected.size;
            summarize();
          });
          row.append(check, element(doc, 'span', '', option.name), element(doc, 'small', '', String(option.count)));
          list.append(row);
        }
        offset += batch.length;
        if (offset < visible.length) {
          const next = button('Show more', () => {
            const index = list.children.length - 1;
            next.remove();
            more();
            list.children[index]?.querySelector('input')?.focus();
          });
          list.append(next);
        }
      }
      more();
      if (!visible.length) list.append(element(doc, 'span', '', 'No results'));
      if (focused !== undefined) {
        const checkbox = Array.from(list.children, row => row.querySelector('input'))
          .find(check => check?.dataset.facet === focused);
        (checkbox || search).focus();
      }
    }
    search.addEventListener('input', draw);
    return {
      clear,
      get selected() { return selected.keys(); },
      update(values) {
        options = new Map(values.map(option => [option.key, option]));
        draw();
      },
    };
  }
  const artists = filter('Artists / Bands');
  const genres = filter('Genres');
  const targets = { count: 25, hours: 2 };
  let mode = 'count';
  const length = element(doc, 'div', 'computer-smart-row');
  const slider = input('range', 'Playlist length');
  const amount = input('number', 'Target songs');
  const unit = element(doc, 'span');
  const countUnit = () => mediaType === 'music' ? 'songs' : 'tracks';
  function setMode(value) {
    mode = value;
    const hours = mode === 'hours';
    for (const field of [slider, amount]) {
      field.min = hours ? '0.25' : '1';
      field.max = hours ? '24' : '500';
      field.step = hours ? '0.25' : '1';
      field.value = String(targets[mode]);
    }
    amount.setAttribute('aria-label', hours ? 'Target hours' : 'Target ' + countUnit());
    unit.textContent = hours ? 'h' : countUnit();
    syncTarget();
  }
  function syncTarget() {
    targets[mode] = Number(slider.value);
    amount.value = mode === 'hours' ? String(targets.hours) : slider.value;
    slider.setAttribute('aria-valuetext', amount.value + ' ' + unit.textContent);
    if (matches) updatePreview();
  }
  slider.addEventListener('input', syncTarget);
  amount.addEventListener('input', () => {
    if (!amount.value || amount.validity?.valid === false) return;
    slider.value = amount.value;
    targets[mode] = Number(slider.value);
    slider.setAttribute('aria-valuetext', slider.value + ' ' + unit.textContent);
    if (matches) updatePreview();
  });
  amount.addEventListener('change', () => {
    if (amount.value) slider.value = amount.value;
    syncTarget();
  });
  setMode('count');
  length.append(segments('Length target', [['count', 'Count'], ['hours', 'Hours']], setMode), slider, amount, unit);
  const footer = element(doc, 'div', 'computer-smart-row');
  const status = element(doc, 'span', 'computer-smart-summary');
  status.setAttribute('role', 'status');
  const replace = input('checkbox', 'Replace existing tracks');
  const replaceLabel = element(doc, 'label');
  replaceLabel.append(replace, element(doc, 'span', '', 'Replace existing tracks'));
  replace.addEventListener('change', refresh);
  const create = button('Create playlist', () => {
    if (create.disabled) return;
    submit(draft.picked, draft.duration, mediaType, replace.checked);
  });
  create.className += ' computer-smart-create';
  footer.append(status, replaceLabel, create);
  root.append(heading, filters, length, footer);

  function summarize() {
    matches = smartPlaylistMatches(pool, { artists: artists.selected, genres: genres.selected });
    updatePreview();
  }
  function updatePreview() {
    const { matchCount, totalDuration, timedCount } = matches;
    const noun = mediaType === 'music' ? 'song' : mediaType === 'videos' ? 'video' : 'track';
    create.disabled = !(mode === 'hours' ? timedCount : matchCount);
    if (!matchCount) {
      status.textContent = 'No local ' + noun + 's match those filters yet.';
      return;
    }
    draft = pickSmartPlaylist(matches, { mode, targetCount: targets.count, targetHours: targets.hours });
    const count = draft.picked.length;
    const hasUntimed = mode === 'count'
      && draft.picked.some(entry => !Number.isFinite(entry.duration) || entry.duration <= 0);
    const preview = create.disabled ? 'Hours requires tracks with known durations'
      : count + ' selected (' + totalDurationText(draft.duration) + (hasUntimed ? ' of known duration' : '') + ')';
    status.textContent = matchCount + ' matching ' + noun + (matchCount === 1 ? '' : 's')
      + (matches.artists.size && matches.genres.size ? ' by any selected artist or in any selected genre' : '')
      + ' (' + totalDurationText(totalDuration) + ' available). ' + preview + '.'
      + (matches.artists.size + matches.genres.size > 1 ? ' The mix balances selections where possible.' : '');
  }
  function refresh() {
    const { items, favorites, excludeIds, offline, missingFiles } = source();
    replaceLabel.hidden = !excludeIds.size;
    if (replaceLabel.hidden) replace.checked = false;
    pool = smartPlaylistPool(items, favorites, {
      mediaType, favoritesOnly: favorite.checked, excludeIds: replace.checked ? undefined : excludeIds, offline, missingFiles,
    });
    artists.update(pool.artists);
    genres.update(pool.genres);
    create.textContent = !excludeIds.size ? 'Create playlist' : replace.checked ? 'Replace tracks' : 'Add smart tracks';
    summarize();
  }
  return { root, refresh };
}

export function mountComputerPlaylist(host, hooks) {
  const doc = host.ownerDocument;
  const root = element(doc, 'div', 'computer-playlist-view');
  const header = element(doc, 'div', 'computer-playlist-header');
  const titleWrap = element(doc, 'div', 'computer-playlist-title');
  const nameButton = element(doc, 'button', 'computer-playlist-name');
  nameButton.type = 'button';
  nameButton.setAttribute('aria-label', 'Rename playlist');
  const pencil = element(doc, 'button', 'computer-playlist-rename-btn');
  pencil.type = 'button';
  pencil.setAttribute('aria-label', 'Rename playlist');
  pencil.title = 'Rename playlist';
  pencil.append(svgIcon(doc, ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z']));
  titleWrap.append(nameButton, pencil);
  const nameInput = element(doc, 'input', 'computer-playlist-rename');
  nameInput.type = 'text';
  nameInput.maxLength = 80;
  nameInput.hidden = true;
  nameInput.setAttribute('aria-label', 'Playlist name');
  const count = element(doc, 'span', 'computer-playlist-count');
  const note = element(doc, 'span', 'computer-playlist-note');
  const play = element(doc, 'button', 'btn', 'Play');
  play.type = 'button';
  const shuffle = element(doc, 'button', 'btn', 'Shuffle');
  shuffle.type = 'button';
  const file = element(doc, 'input');
  file.type = 'file';
  file.accept = '.m3u,.m3u8,.cue';
  file.setAttribute('accept', file.accept);
  file.hidden = true;
  file.setAttribute('aria-label', 'Choose playlist file');
  const importButton = element(doc, 'button', 'btn', 'Import');
  importButton.type = 'button';
  importButton.title = 'Import playlist (.m3u, .m3u8, or .cue)';
  importButton.setAttribute('aria-label', importButton.title);
  const exportButton = element(doc, 'button', 'btn', 'Export');
  exportButton.type = 'button';
  exportButton.setAttribute('aria-label', 'Export playlist (.m3u8)');
  const lock = element(doc, 'button', 'btn computer-playlist-lock', 'Lock');
  lock.type = 'button';
  const lockMark = element(doc, 'span', 'computer-lock-mark');
  lockMark.setAttribute('aria-hidden', 'true');
  lock.append(lockMark);
  const removeSelected = element(doc, 'button', 'btn computer-playlist-remove-selected', 'Remove selected (0)');
  removeSelected.type = 'button';
  removeSelected.title = 'Remove highlighted tracks from this playlist (Delete or Backspace)';
  removeSelected.hidden = true;
  const remove = element(doc, 'button', 'btn', 'Remove playlist');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remove playlist');
  const smart = element(doc, 'button', 'btn computer-smart-toggle', 'Smart Playlist');
  smart.type = 'button';
  smart.setAttribute('aria-expanded', 'false');
  header.append(titleWrap, nameInput, count, note, play, shuffle, smart, importButton, file, exportButton, lock);
  (hooks.selectionBar || header).append(removeSelected);
  header.append(remove);
  root.append(header);
  host.append(root);

  let current = null;
  let currentEntries = [];
  let editing = false;

  const columns = [
    {
      name: 'Grip', heading: '', ariaLabel: 'Drag to reorder', sortable: false,
      render(cell) {
        if (cell.children.length) return;
        const grip = element(doc, 'span', 'computer-playlist-grip');
        grip.setAttribute('aria-hidden', 'true');
        grip.append(svgIcon(doc, ['M9 6h.01M9 12h.01M9 18h.01', 'M15 6h.01M15 12h.01M15 18h.01']));
        cell.append(grip);
      },
    },
    { name: 'Track', heading: '#', ariaLabel: 'Track number', key: (entry) => entry.track ?? '', sortKey: trackNumber, numeric: true },
    { name: 'Title', key: (entry) => entry.cueTitle || (entry.kind === 'video'
      ? videoTitle(entry, { titleSource: hooks.videoTitleSource?.() }) : (entry.title || fileName(entry) || '')), wrap: true },
    { name: 'Artist', key: (entry) => entry.artist || '', wrap: true },
    { name: 'Start', key: (entry) => entry.cueStart, numeric: true, text: (entry) => formatStart(entry.cueStart) },
    {
      name: 'Length', numeric: true,
      key(entry) {
        if (entry.cueStart == null) return entry.duration;
        const end = entry.cueEnd ?? entry.duration;
        return end > entry.cueStart ? end - entry.cueStart : null;
      },
      text(entry) {
        if (entry.cueStart == null) return entryDurationText(entry);
        const end = entry.cueEnd ?? entry.duration;
        return end > entry.cueStart ? formatStart(end - entry.cueStart) : '';
      },
    },
    { name: 'Format', key: (entry) => entry.kind === 'video' ? computerFileFormat(entry) : formatLabel(entry) },
    { name: 'Size', key: entry => entry.size, numeric: true, text: entry => sizeText(entry.size) },
    {
      name: 'Actions',
      heading: '',
      ariaLabel: 'Track actions',
      sortable: false,
      render(cell, entry) {
        cell.replaceChildren();
        const drop = element(doc, 'button', 'computer-playlist-remove');
        drop.type = 'button';
        drop.setAttribute('aria-label', 'Remove track');
        drop.title = 'Remove from playlist';
        drop.append(svgIcon(doc, ['M6 6l12 12', 'M18 6L6 18']));
        drop.addEventListener('dragstart', (event) => event.preventDefault?.());
        drop.addEventListener('click', (event) => {
          event.stopPropagation?.();
          if (current) hooks.onRemove?.(current, entry);
        });
        cell.append(drop);
      },
    },
  ];

  function samePlaylist(payload) {
    return payload?.source?.list === 'playlist' && payload.source.playlistId === current?.id;
  }

  let displayedEntries = [];
  let renderedOrder = hooks.previousOrder;
  const sort = computerTableSort(columns, () => drawRows(table.position?.() ?? 0, null), renderedOrder?.sort, { custom: true });

  const missing = entry => entry.missing || hooks.missing?.(entry);
  const playable = entry => !entry.error && !hooks.offline?.(entry) && !missing(entry);
  function playTrack(index, options, target) {
    // Standalone lists without rejection feedback use the original four arguments.
    if (!hooks.onOffline && !hooks.onMissing) return hooks.onPlay?.(current, displayedEntries, index, options);
    return hooks.onPlay?.(current, displayedEntries, index, options, target);
  }

  const table = mountComputerTable(root, {
    columns,
    onSort: sort.onSort,
    label: 'Playlist tracks',
    layout: 'playlist',
    structured: true,
    favoritable: false,
    selectionListId: () => `playlist:${current?.id || ''}`,
    dragSource: () => (current ? { list: 'playlist', playlistId: current.id } : null),
    reorderDrop: {
      accepts: (payload) => !sort.choice && samePlaylist(payload),
      acceptsCopy: hooks.acceptsDrop,
      read: (event) => hooks.readPayload?.(event),
      onDrop(payload, toIndex) {
        if (current && !sort.choice) hooks.onReorder?.(current, payload?.source?.keys || [], toIndex);
      },
    },
    windowOptions: hooks.windowOptions,
    offline: hooks.offline, onOffline: hooks.onOffline, missing, onMissing: hooks.onMissing,
    onPlay: (index, _entry, options, target) => playTrack(index, options, target),
    currentId: hooks.currentId,
    technical: typeof hooks.technical === 'function' ? hooks.technical : () => false,
  });

  // A file can appear more than once. Availability changes keep both keys stable.
  function orderSignature(entries) {
    return entries.map(entry => `${entry.playlistKey || ''}\u001f${entry.id}`).join('\0');
  }

  function drawRows(top, focus) {
    if (!current) return;
    displayedEntries = sort.choice ? sort.apply(currentEntries) : currentEntries;
    const signature = `${orderSignature(currentEntries)}\u001e${orderSignature(displayedEntries)}`;
    if (renderedOrder?.id === current.id && (renderedOrder.signature !== signature || renderedOrder.sort !== sort.choice)) {
      hooks.onNavigate?.();
    }
    renderedOrder = { id: current.id, signature, sort: sort.choice };
    const rows = displayedEntries.map((entry, index) => ({
      entry,
      index,
      key: entry.playlistKey || entry.id,
      isCurrent: () => hooks.isCurrent?.(current, entry),
      action: (options, target) => playTrack(index, options, target),
    }));
    table.update(rows, sort.choice, top, focus);
  }

  let builder;
  function showBuilder(open) {
    if (open && !builder) {
      table.hideDropLine();
      builder = smartBuilder(doc, () => ({
        items: [], ...hooks.smartSource?.(), excludeIds: new Set(currentEntries.map(entry => entry.id)),
      }), (picked, duration, type, replace) => {
        if (!picked.length || !hooks.onSmart?.(current, picked, duration, type, replace)) return;
        showBuilder(false);
        smart.focus?.();
      });
      root.append(builder.root);
      hooks.bindDrop(builder.root, event => hooks.onDrop?.(event, current));
    }
    if (!open && builder) {
      const focused = builder.root.contains(doc.activeElement);
      builder.root.remove();
      if (focused) smart.focus?.({ preventScroll: true });
      builder = null;
    }
    smart.setAttribute('aria-expanded', String(open));
    table.viewport.hidden = open;
    builder?.refresh();
  }
  smart.addEventListener('click', () => {
    if (!currentEntries.length && builder) builder.root.querySelector?.('button')?.focus();
    else showBuilder(!builder);
  });

  function selectionToken() {
    return `playlist:${current?.id || ''}`;
  }

  function syncRemoveSelected() {
    remove.disabled = syncSelectionRemoval(removeSelected, selectionToken()) > 0;
  }

  const unwatchSelection = computerSelection()?.subscribe(syncRemoveSelected) || (() => {});

  function paint(playlist, entries) {
    const locked = playlist.locked === true;
    if (!editing) {
      nameButton.textContent = playlist.name;
      titleWrap.hidden = false;
      nameButton.hidden = false;
      nameInput.hidden = true;
    }
    play.disabled = shuffle.disabled = !entries.some(entry => !entry.error || hooks.offline?.(entry) || missing(entry));
    importButton.disabled = file.disabled = locked;
    importButton.title = locked ? 'Unlock this playlist to import' : 'Import playlist (.m3u, .m3u8, or .cue)';
    exportButton.disabled = !entries.some(entry => !entry.missing && !entry.ephemeral && !entry.id.startsWith('dropped:'));
    exportButton.title = exportButton.disabled ? 'No local tracks to export (.m3u8)' : 'Export UTF-8 playlist (.m3u8) to Downloads';
    count.textContent = entries.length === 1 ? '1 track' : `${entries.length} tracks`;
    root.dataset.playlistName = playlist.name;
    root.dataset.playlistLocked = String(locked);
    note.textContent = locked && entries.some(entry => entry.ephemeral)
      ? 'Saved except session-only drops' : locked ? 'Saved' : 'Session';
    lock.textContent = locked ? 'Unlock' : 'Lock';
    lock.append(lockMark);
    lock.setAttribute('aria-pressed', locked ? 'true' : 'false');
    lock.title = locked ? LOCK_ON : LOCK_OFF;
    lockMark.hidden = !locked;
    syncRemoveSelected();
  }

  function commitName() {
    if (!editing) return;
    editing = false;
    const value = nameInput.value;
    nameInput.hidden = true;
    titleWrap.hidden = false;
    nameButton.hidden = false;
    if (current) hooks.onRename?.(current, value);
  }

  function beginRename() {
    if (!current) return;
    editing = true;
    nameInput.value = current.name;
    titleWrap.hidden = true;
    nameButton.hidden = true;
    nameInput.hidden = false;
    nameInput.focus?.();
    nameInput.select?.();
  }

  nameButton.addEventListener('click', () => beginRename());
  pencil.addEventListener('click', (event) => {
    event.stopPropagation?.();
    beginRename();
  });
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault?.();
      commitName();
      nameButton.focus?.();
    } else if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      editing = false;
      titleWrap.hidden = false;
      nameInput.value = current?.name || '';
      nameInput.hidden = true;
      nameButton.hidden = false;
      nameButton.focus?.();
    }
  });
  nameInput.addEventListener('blur', () => commitName());
  play.addEventListener('click', () => {
    const index = displayedEntries.findIndex(playable);
    if (index >= 0) return playTrack(index, undefined, play);
    if (displayedEntries.some(entry => hooks.offline?.(entry))) return hooks.onOffline?.(play);
    if (displayedEntries.some(missing)) return hooks.onMissing?.(play);
  });
  shuffle.addEventListener('click', () => hooks.onShuffle?.(current, displayedEntries, shuffle));
  exportButton.addEventListener('click', () => {
    if (current && !exportButton.disabled) hooks.onExport?.(current);
  });
  importButton.addEventListener('click', () => {
    if (!importButton.disabled) file.click?.();
  });
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (chosen && current && !importButton.disabled) hooks.onImport?.(current, chosen);
  });
  lock.addEventListener('click', () => {
    if (current) hooks.onLock?.(current, current.locked !== true);
  });
  function removeSelection() {
    if (current) hooks.onRemoveSelected?.(current);
  }
  removeSelected.addEventListener('click', removeSelection);
  remove.addEventListener('click', () => {
    if (current && !remove.disabled) hooks.onRemovePlaylist?.(current);
  });

  function onPlaylistKeydown(event) {
    if (!current) return;
    handleListKeydown(event, table, selectionToken(), removeSelection,
      (keys, delta) => { if (!sort.choice) hooks.onNudge?.(current, keys, delta); });
  }
  root.addEventListener('keydown', onPlaylistKeydown);

  // Accept external files over the whole view, keeping reorder feedback
  // and internal track drops scoped to the viewport.
  root.addEventListener('drop', event => {
    if (event.dataTransfer?.files?.length && !builder?.root.contains(event.target) && !table.viewport.contains(event.target)) hooks.onDrop?.(event, current);
  });
  hooks.bindDrop(table.viewport, (event) => {
    if (samePlaylist(hooks.readPayload?.(event))) return;
    hooks.onDrop?.(event, current);
  }, (event) => {
    if (samePlaylist(hooks.readPayload?.(event))) return false;
    return hooks.acceptsDrop ? hooks.acceptsDrop(event) : true;
  });

  return {
    viewport: table.viewport,
    renderedOrder: () => renderedOrder,
    hideDropLine: table.hideDropLine,
    position: table.position,
    captureAnchor: table.captureAnchor,
    focusedRow: table.focusedRow,
    focus: table.focus,
    listItems: table.listItems,
    scrollToIndex: table.scrollToIndex,
    topIndex: table.topIndex,
    markPlaying() { table.markPlaying?.(); },
    markFavorites() { builder?.refresh(); },
    update(playlist, entries, saved) {
      const switched = current?.id !== playlist.id;
      const filled = entries.length > 0 && !currentEntries.length;
      if (switched) {
        if (renderedOrder?.id !== playlist.id) sort.reset();
        table.hideDropLine();
        editing = false;
        showBuilder(false);
      }
      current = playlist;
      currentEntries = entries;
      const focus = saved && (saved.key != null || saved.anchorKey != null) ? saved : null;
      const top = saved?.top ?? (switched ? 0 : table.position?.()) ?? 0;
      paint(playlist, entries);
      showBuilder(!entries.length || Boolean(builder && !filled));
      drawRows(top, focus);
    },
    destroy() {
      root.removeEventListener('keydown', onPlaylistKeydown);
      unwatchSelection();
      removeSelected.remove();
      table.destroy?.();
      root.remove();
    },
  };
}
