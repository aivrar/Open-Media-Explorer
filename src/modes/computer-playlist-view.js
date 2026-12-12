/**
 * The open Computer session playlist: rename, lock, cue import, and the track list.
 */

import { entryDurationText } from '../lib/computer-catalog.js';
import { computerSelection } from '../lib/computer-selection.js';
import { mountComputerTable } from './computer-table.js';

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

function typingTarget(target) {
  return target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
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
  file.accept = '.cue';
  file.setAttribute('accept', '.cue');
  file.hidden = true;
  file.setAttribute('aria-label', 'Choose cue sheet');
  const importCue = element(doc, 'button', 'btn', 'Import .cue');
  importCue.type = 'button';
  const lock = element(doc, 'button', 'btn computer-playlist-lock', 'Lock');
  lock.type = 'button';
  const lockMark = element(doc, 'span', 'computer-lock-mark');
  lockMark.setAttribute('aria-hidden', 'true');
  lock.append(lockMark);
  const removeSelected = element(doc, 'button', 'btn computer-playlist-remove-selected', 'Remove selected (0)');
  removeSelected.type = 'button';
  removeSelected.hidden = true;
  const remove = element(doc, 'button', 'btn', 'Remove');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remove playlist');
  header.append(titleWrap, nameInput, count, note, play, shuffle, importCue, file, lock, removeSelected, remove);
  root.append(header);
  host.append(root);

  let current = null;
  let currentEntries = [];
  let editing = false;

  const columns = [
    {
      name: 'Grip', heading: '', ariaLabel: 'Drag to reorder',
      render(cell) {
        if (cell.children.length) return;
        const grip = element(doc, 'span', 'computer-playlist-grip');
        grip.setAttribute('aria-hidden', 'true');
        grip.append(svgIcon(doc, ['M9 6h.01M9 12h.01M9 18h.01', 'M15 6h.01M15 12h.01M15 18h.01']));
        cell.append(grip);
      },
    },
    { name: 'Track', heading: '#', ariaLabel: 'Track number', key: (entry) => entry.track ?? '', numeric: true },
    { name: 'Title', key: (entry) => entry.title || '', wrap: true },
    { name: 'Artist', key: (entry) => entry.artist || '', wrap: true },
    { name: 'Start', key: (entry) => entry.cueStart, numeric: true, text: (entry) => formatStart(entry.cueStart) },
    {
      name: 'Length', numeric: true, text(entry) {
        if (entry.cueStart == null) return entryDurationText(entry);
        const end = entry.cueEnd ?? entry.duration;
        return end > entry.cueStart ? formatStart(end - entry.cueStart) : '';
      },
    },
    {
      name: 'Actions',
      heading: '',
      ariaLabel: 'Track actions',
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

  const table = mountComputerTable(root, {
    columns,
    label: 'Playlist tracks',
    layout: 'playlist',
    structured: true,
    favoritable: false,
    selectionListId: () => `playlist:${current?.id || ''}`,
    dragSource: () => (current ? { list: 'playlist', playlistId: current.id } : null),
    reorderDrop: {
      accepts: samePlaylist,
      read: (event) => hooks.readPayload?.(event),
      onDrop(payload, toIndex) {
        if (current) hooks.onReorder?.(current, payload?.source?.keys || [], toIndex);
      },
    },
    windowOptions: hooks.windowOptions,
    onPlay: (index) => hooks.onPlay?.(current, currentEntries, index),
    currentId: hooks.currentId,
    technical: typeof hooks.technical === 'function' ? hooks.technical : () => false,
  });

  function selectionToken() {
    return `playlist:${current?.id || ''}`;
  }

  function syncRemoveSelected() {
    const picked = computerSelection();
    const n = picked?.owns(selectionToken()) ? picked.size() : 0;
    removeSelected.hidden = n < 2;
    removeSelected.textContent = `Remove selected (${n})`;
    removeSelected.setAttribute('aria-label', `Remove selected (${n})`);
  }

  const unwatchSelection = computerSelection()?.subscribe(() => syncRemoveSelected()) || (() => {});

  function paint(playlist, entries) {
    const locked = playlist.locked === true;
    if (!editing) {
      nameButton.textContent = playlist.name;
      titleWrap.hidden = false;
      nameButton.hidden = false;
      nameInput.hidden = true;
    }
    play.disabled = shuffle.disabled = !entries.some((entry) => !entry.error);
    count.textContent = entries.length === 1 ? '1 track' : `${entries.length} tracks`;
    note.textContent = locked ? 'Saved' : 'Session';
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

  function selectedKeys() {
    const picked = computerSelection();
    if (picked?.owns(selectionToken()) && picked.size()) return picked.keys();
    const focused = table.focusedRow?.();
    return focused?.key != null ? [focused.key] : [];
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
  play.addEventListener('click', () => hooks.onPlay?.(current, currentEntries, currentEntries.findIndex((entry) => !entry.error)));
  shuffle.addEventListener('click', () => hooks.onShuffle?.(current, currentEntries));
  importCue.addEventListener('click', () => file.click?.());
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (chosen && current) hooks.onImport?.(current, chosen);
  });
  lock.addEventListener('click', () => {
    if (current) hooks.onLock?.(current, current.locked !== true);
  });
  removeSelected.addEventListener('click', () => {
    if (current) hooks.onRemoveSelected?.(current);
  });
  remove.addEventListener('click', () => {
    if (current) hooks.onRemovePlaylist?.(current);
  });

  function onPlaylistKeydown(event) {
    if (typingTarget(event.target)) return;
    const insideList = event.target === table.viewport || table.viewport.contains?.(event.target);
    if (!insideList || !current) return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const picked = computerSelection();
      if (!picked?.owns(selectionToken()) || !picked.size()) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      hooks.onRemoveSelected?.(current);
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!delta) return;
    const keys = selectedKeys();
    if (!keys.length) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    hooks.onNudge?.(current, keys, delta);
  }
  root.addEventListener('keydown', onPlaylistKeydown);

  hooks.bindDrop(table.viewport, (event) => {
    if (samePlaylist(hooks.readPayload?.(event))) return;
    hooks.onDrop?.(event, current);
  }, (event) => {
    if (samePlaylist(hooks.readPayload?.(event))) return false;
    return hooks.acceptsDrop ? hooks.acceptsDrop(event) : true;
  });

  return {
    viewport: table.viewport,
    hideDropLine: table.hideDropLine,
    position: table.position,
    captureAnchor: table.captureAnchor,
    focusedRow: table.focusedRow,
    focus: table.focus,
    listItems: table.listItems,
    scrollToIndex: table.scrollToIndex,
    topIndex: table.topIndex,
    markPlaying() { table.markPlaying?.(); },
    update(playlist, entries, saved) {
      const switched = current?.id !== playlist.id;
      if (switched) editing = false;
      current = playlist;
      currentEntries = entries;
      const focus = saved && (saved.key != null || saved.anchorKey != null) ? saved : null;
      const top = saved?.top ?? (switched ? 0 : table.position?.()) ?? 0;
      const rows = entries.map((entry, index) => ({
        entry,
        index,
        key: entry.playlistKey || entry.id,
        isCurrent: () => hooks.isCurrent?.(playlist, entry),
        action: options => hooks.onPlay?.(playlist, entries, index, options),
      }));
      paint(playlist, entries);
      table.update(rows, null, top, focus);
    },
    destroy() {
      root.removeEventListener('keydown', onPlaylistKeydown);
      unwatchSelection();
      table.destroy?.();
      root.remove();
    },
  };
}
