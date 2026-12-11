/**
 * The open Computer session playlist: rename, lock, cue import, and the track list.
 */

import { mountComputerTable } from './computer-table.js';

const LOCK_OFF = 'Session playlist (clears on close) -- click lock to save';
const LOCK_ON = 'Saved playlist (persists across restarts) -- click to make session-only';

function element(doc, tag, className, text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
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

export function mountComputerPlaylist(host, hooks) {
  const doc = host.ownerDocument;
  const root = element(doc, 'div', 'computer-playlist-view');
  const header = element(doc, 'div', 'computer-playlist-header');
  const nameButton = element(doc, 'button', 'computer-playlist-name');
  nameButton.type = 'button';
  nameButton.setAttribute('aria-label', 'Rename playlist');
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
  const remove = element(doc, 'button', 'btn', 'Remove');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remove playlist');
  header.append(nameButton, nameInput, count, note, play, shuffle, importCue, file, lock, remove);
  root.append(header);
  host.append(root);

  let current = null;
  let currentEntries = [];
  let editing = false;

  const columns = [
    { name: 'Track', heading: '#', ariaLabel: 'Track number', key: (entry) => entry.track ?? '', numeric: true },
    { name: 'Title', key: (entry) => entry.title || '', wrap: true },
    { name: 'Artist', key: (entry) => entry.artist || '', wrap: true },
    { name: 'Start', key: (entry) => entry.cueStart, numeric: true, text: (entry) => formatStart(entry.cueStart) },
    {
      name: 'Actions',
      heading: '',
      ariaLabel: 'Track actions',
      render(cell, entry, index) {
        cell.replaceChildren();
        const up = element(doc, 'button', 'btn computer-playlist-move', 'Up');
        up.type = 'button';
        up.setAttribute('aria-label', 'Move up');
        up.disabled = index <= 0;
        const down = element(doc, 'button', 'btn computer-playlist-move', 'Down');
        down.type = 'button';
        down.setAttribute('aria-label', 'Move down');
        down.disabled = index < 0 || index >= currentEntries.length - 1;
        const drop = element(doc, 'button', 'btn computer-playlist-remove', 'Remove');
        drop.type = 'button';
        drop.setAttribute('aria-label', `Remove ${entry.title || 'track'}`);
        const stop = (event) => event.stopPropagation?.();
        up.addEventListener('click', (event) => {
          stop(event);
          if (current && index > 0) hooks.onMove?.(current, index, index - 1);
        });
        down.addEventListener('click', (event) => {
          stop(event);
          if (current && index >= 0 && index < currentEntries.length - 1) hooks.onMove?.(current, index, index + 1);
        });
        drop.addEventListener('click', (event) => {
          stop(event);
          if (current) hooks.onRemove?.(current, entry);
        });
        cell.append(up, down, drop);
      },
    },
  ];

  const table = mountComputerTable(root, {
    columns,
    label: 'Playlist tracks',
    layout: 'playlist',
    structured: true,
    favoritable: false,
    selectionListId: () => `playlist:${current?.id || ''}`,
    windowOptions: hooks.windowOptions,
    onPlay: (index) => hooks.onPlay?.(current, currentEntries, index),
    currentId: hooks.currentId,
    technical: typeof hooks.technical === 'function' ? hooks.technical : () => false,
  });

  function paint(playlist, entries) {
    const locked = playlist.locked === true;
    if (!editing && doc.activeElement !== nameInput) {
      nameButton.textContent = playlist.name;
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
  }

  function commitName() {
    if (!editing) return;
    editing = false;
    const value = nameInput.value;
    nameInput.hidden = true;
    nameButton.hidden = false;
    if (current) hooks.onRename?.(current, value);
  }

  nameButton.addEventListener('click', () => {
    if (!current) return;
    editing = true;
    nameInput.value = current.name;
    nameButton.hidden = true;
    nameInput.hidden = false;
    nameInput.focus?.();
  });
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault?.();
      commitName();
    } else if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      editing = false;
      nameInput.value = current?.name || '';
      nameInput.hidden = true;
      nameButton.hidden = false;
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
  remove.addEventListener('click', () => {
    if (current) hooks.onRemovePlaylist?.(current);
  });

  let dropDepth = 0;
  const markDrop = (on) => {
    root.classList?.toggle?.('is-drop-target', on);
    const names = String(root.className || '').split(' ').filter((name) => name && name !== 'is-drop-target');
    if (on) names.push('is-drop-target');
    root.className = names.join(' ');
  };
  root.addEventListener('dragenter', (event) => {
    if (!hooks.acceptDrop?.(event)) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    dropDepth += 1;
    markDrop(true);
  });
  root.addEventListener('dragover', (event) => {
    if (!hooks.acceptDrop?.(event)) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  root.addEventListener('dragleave', () => {
    dropDepth = Math.max(0, dropDepth - 1);
    if (dropDepth === 0) markDrop(false);
  });
  root.addEventListener('drop', (event) => {
    dropDepth = 0;
    markDrop(false);
    hooks.onDrop?.(event, current);
  });

  return {
    viewport: table.viewport,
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
      const top = saved?.top ?? (switched ? 0 : table.position?.()) ?? 0;
      const rows = entries.map((entry, index) => ({
        entry,
        index,
        key: entry.playlistKey || entry.id,
        isCurrent: () => hooks.isCurrent?.(playlist, entry),
        action: () => hooks.onPlay?.(playlist, entries, index),
      }));
      table.update(rows, null, top);
      paint(playlist, entries);
    },
    destroy() {
      table.destroy?.();
      root.remove();
    },
  };
}
