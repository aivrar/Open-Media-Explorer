import {
  durationText, fileName, formatDetails, formatLabel, sizeText, videoQuality, videoTitle,
} from '../lib/computer-catalog.js';
import { mountComputerWindow } from './computer-window.js';

const ROW_HEIGHT = 36;
const HEADER_HEIGHT = 36;

const songTitle = (entry) => entry.title || fileName(entry);
const title = { name: 'Title', key: songTitle, wrap: true };
const artist = { name: 'Artist', key: (entry) => entry.artist, wrap: true };
const year = { name: 'Year', key: (entry) => entry.year, numeric: true };
const length = { name: 'Length', key: (entry) => entry.duration, numeric: true, text: (entry) => durationText(entry.duration) };
const format = { name: 'Format', key: formatLabel, tooltip: formatDetails };

export const SONG_COLUMNS = [
  title, artist, { name: 'Album', key: (entry) => entry.album, wrap: true }, year, length, format,
];
export const VIDEO_COLUMNS = [
  { name: 'Title', key: videoTitle, wrap: true }, year, length,
  { name: 'Size', key: (entry) => entry.size, numeric: true, text: (entry) => sizeText(entry.size) },
  { name: 'Quality', key: (entry) => entry.height, numeric: true, text: videoQuality },
];

export function trackColumns(album) {
  return [
    { name: 'Track', key: (entry) => entry.track },
    title,
    { ...artist, key: (entry) => entry.artist === album.artist ? '' : entry.artist, empty: '' },
    ...(album.format === 'Mixed' ? [format] : []),
    length,
  ];
}

export function mountComputerTable(host, {
  columns, label, layout, onSort, onPlay, currentId, technical, windowOptions, structured = layout === 'tracks',
}) {
  const doc = host.ownerDocument;
  const viewport = doc.createElement('div');
  viewport.className = 'computer-viewport computer-table-scroll';
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', label);
  const table = doc.createElement('table');
  table.className = `computer-table computer-table-${layout}`;
  table.setAttribute('aria-label', label);
  const thead = doc.createElement('thead');
  const header = doc.createElement('tr');
  header.setAttribute('aria-rowindex', '1');
  const headers = columns.map((column, index) => {
    const th = doc.createElement('th');
    th.setAttribute('scope', 'col');
    th.dataset.column = column.name.toLowerCase();
    if (onSort) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = column.name;
      button.addEventListener('click', () => onSort(index));
      th.append(button);
    } else th.textContent = column.name;
    header.append(th);
    return th;
  });
  thead.append(header);

  function spacer() {
    const row = doc.createElement('tr');
    row.className = 'computer-spacer';
    row.setAttribute('aria-hidden', 'true');
    const cell = doc.createElement('td');
    cell.colSpan = columns.length;
    row.append(cell);
    return { row, cell };
  }

  const body = doc.createElement('tbody');
  const top = spacer();
  const bottom = spacer();
  body.append(top.row, bottom.row);
  table.append(thead, body);
  viewport.append(table);
  host.append(viewport);
  let data = [];
  let leading = [];
  function rowAt(index) {
    if (index < leading.length) return leading[index];
    const offset = index - leading.length;
    return structured ? data[offset] : { entry: data[offset], index: offset };
  }

  function mark(row, entry) {
    const playing = currentId() === `computer:${entry.id}`;
    row.classList.toggle('is-playing', playing);
    if (playing) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  }

  const windowed = mountComputerWindow(viewport, body, {
    ...windowOptions,
    stride: ROW_HEIGHT,
    headerHeight: HEADER_HEIGHT,
    endMarker: bottom.row,
    canFocus: (index) => !rowAt(index).heading,
    indexOfKey(key) {
      const before = leading.findIndex((item) => item.key === key);
      if (before >= 0) return before;
      const index = data.findIndex((item) => (structured ? item.key ?? item.entry?.id : item.id) === key);
      return index < 0 ? index : index + leading.length;
    },
    placeWindow({ start, end, total }) {
      top.cell.style.height = `${start * ROW_HEIGHT}px`;
      bottom.cell.style.height = `${total - end * ROW_HEIGHT}px`;
    },
    makeRow(index) {
      const item = rowAt(index);
      const row = doc.createElement('tr');
      row.setAttribute('aria-rowindex', index + 2);
      if (item.heading) {
        row.className = 'computer-disc';
        const cell = doc.createElement('th');
        cell.colSpan = columns.length;
        cell.textContent = item.heading;
        row.append(cell);
        return { node: row, focusable: false };
      }

      const { entry, folder } = item;
      const error = entry?.error || folder?.error;
      if (error) row.classList.add('has-error');
      const action = item.action || (() => onPlay(item.index));
      if (folder) {
        row.classList.add('computer-directory-row');
        row.title = error || folder.path;
        const cell = doc.createElement('td');
        cell.colSpan = columns.length;
        const name = doc.createElement('span');
        name.className = 'computer-directory-name';
        const icon = doc.createElement('span');
        icon.className = 'computer-folder-mark';
        icon.setAttribute('aria-hidden', 'true');
        const title = doc.createElement('span');
        title.className = 'computer-cell-wrap';
        title.textContent = folder.title;
        title.title = folder.path;
        const facts = doc.createElement('span');
        facts.className = 'computer-quiet';
        facts.textContent = item.facts;
        name.append(icon, title, facts);
        cell.append(name);
        row.append(cell);
        row.addEventListener('click', action);
      } else {
        if (error) row.title = error;
        for (const column of columns) {
          const cell = doc.createElement('td');
          if (column.action) {
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'btn computer-row-play';
            button.textContent = 'Play';
            button.tabIndex = -1;
            button.setAttribute('aria-label', `Play ${songTitle(entry)}`);
            button.addEventListener('click', action);
            cell.append(button);
          } else {
            const value = column.text ? column.text(entry, technical()) : column.key(entry);
            const text = String(value ?? (column.empty ?? '—')) || (column.empty ?? '—');
            const tooltip = error || column.tooltip?.(entry) || value;
            if (tooltip) cell.title = String(tooltip);
            if (column.wrap) {
              const label = doc.createElement('span');
              label.className = 'computer-cell-wrap';
              label.textContent = text;
              cell.append(label);
            } else cell.textContent = text;
          }
          row.append(cell);
        }
        if (item.markPlaying !== false) mark(row, entry);
        if (item.openOnClick) row.addEventListener('click', action);
        else row.addEventListener('dblclick', (event) => { if (event.target.tagName !== 'BUTTON') action(); });
      }
      row.addEventListener('keydown', (event) => {
        if (event.target !== row || event.key !== 'Enter' || event.repeat) return;
        event.preventDefault();
        action();
      });
      return { node: row, key: item.key ?? entry?.id, entry: item.markPlaying === false ? null : entry };
    },
  });

  return {
    viewport,
    focusedRow: windowed.focusedRow,
    focus: windowed.focus,
    update(next, sort, scrollTop, restoreFocus, before = []) {
      data = next;
      leading = before;
      table.setAttribute('aria-rowcount', data.length + leading.length + 1);
      if (sort) {
        headers.forEach((th, index) => {
          if (sort.column === index) th.setAttribute('aria-sort', sort.descending ? 'descending' : 'ascending');
          else th.removeAttribute('aria-sort');
        });
      }
      windowed.update(data.length + leading.length, scrollTop, restoreFocus);
    },
    markPlaying() {
      windowed.forEachRow(({ node, entry }) => { if (entry) mark(node, entry); });
    },
    destroy() { windowed.destroy(); viewport.remove(); },
  };
}
