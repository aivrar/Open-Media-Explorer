/**
 * Multi-select and drag payload for Computer rows and collection tiles.
 * Drag data is also kept in memory because dragover cannot read getData.
 */

import { isAudioSnippet } from './computer-catalog.js';
import { cueTimingFields } from './cue-sheet.js';

export const COMPUTER_DRAG_TYPE = 'application/x-worldmedia-computer';

let activePayload = null;
let dragBadge = null;
let boundSelection = null;
const tables = new Set();

export function createComputerSelection() {
  let listId = '';
  let anchor = null;
  let order = [];
  const selected = new Set();
  const itemMap = new Map();
  const listeners = new Set();
  const notify = () => {
    for (const fn of listeners) fn();
  };
  return {
    click({ listId: nextList, key, orderedKeys, toggle, range, item, itemsByKey }) {
      if (nextList !== listId) {
        listId = nextList || '';
        anchor = null;
        order = [];
        selected.clear();
        itemMap.clear();
      }
      if (orderedKeys) order = orderedKeys;
      const remember = (id) => {
        const found = itemsByKey?.get?.(id) || (id === key ? item : null);
        if (found) itemMap.set(id, found);
      };
      if (range && !toggle) {
        const keys = order;
        let from = anchor != null ? keys.indexOf(anchor) : -1;
        const to = keys.indexOf(key);
        if (from < 0) from = to;
        selected.clear();
        itemMap.clear();
        if (from < 0 || to < 0) {
          selected.add(key);
          remember(key);
        } else {
          const start = Math.min(from, to);
          const end = Math.max(from, to);
          for (let i = start; i <= end; i += 1) {
            selected.add(keys[i]);
            remember(keys[i]);
          }
        }
        if (from === to) anchor = key;
      } else if (toggle) {
        if (selected.has(key)) {
          selected.delete(key);
          itemMap.delete(key);
        } else {
          selected.add(key);
          remember(key);
        }
        anchor = key;
      }
      notify();
    },
    anchorAt(token, key) {
      listId = token;
      anchor = key;
      if (!selected.size) return;
      selected.clear();
      itemMap.clear();
      notify();
    },
    clear() {
      if (!selected.size && anchor == null) return;
      anchor = null;
      selected.clear();
      itemMap.clear();
      notify();
    },
    owns(token) { return listId === token && selected.size > 0; },
    reconcile(keys, itemsByKey) {
      order = keys;
      for (const key of selected) {
        if (itemsByKey.has(key)) itemMap.set(key, itemsByKey.get(key));
        else { selected.delete(key); itemMap.delete(key); }
      }
      if (!itemsByKey.has(anchor)) anchor = null;
      notify();
    },
    has(key, token = listId) { return listId === token && selected.has(key); },
    size() { return selected.size; },
    keys() {
      return order.filter((key) => selected.has(key));
    },
    items() {
      return this.keys().map((key) => itemMap.get(key)).filter(Boolean);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function bindComputerSelection(selection) {
  boundSelection = selection;
  const off = selection?.subscribe?.(() => refreshComputerMultiSelect());
  return () => {
    off?.();
    if (boundSelection === selection) boundSelection = null;
  };
}

export function computerSelection() {
  return boundSelection;
}

export function watchComputerTable(refresh) {
  tables.add(refresh);
  return () => tables.delete(refresh);
}

export function refreshComputerMultiSelect() {
  for (const refresh of [...tables]) refresh();
}

export function writeComputerDrag(event, payload) {
  const body = payload && typeof payload === 'object' ? payload : { kind: 'tracks', items: [], count: 0 };
  if (body.count == null) body.count = body.items?.length || 0;
  activePayload = body;
  const json = JSON.stringify(body);
  const transfer = event?.dataTransfer;
  // Custom type plus the in-memory payload only. text/plain would be pasted
  // into the Computer search box (and any other input) on drop.
  try {
    transfer?.clearData?.();
    transfer?.setData?.(COMPUTER_DRAG_TYPE, json);
  } catch (_error) {}
  if (transfer) transfer.effectAllowed = 'copyMove';
  const doc = event?.target?.ownerDocument;
  if (!doc?.createElement || !(body.count > 1)) return;
  let badge = typeof doc.querySelector === 'function' ? doc.querySelector('.computer-drag-badge') : null;
  if (!badge && doc.body) {
    badge = doc.createElement('div');
    badge.className = 'computer-drag-badge';
    badge.textContent = String(body.count);
    doc.body.append?.(badge);
  } else if (badge) badge.textContent = String(body.count);
  dragBadge = badge;
  try { transfer?.setDragImage?.(badge, 12, 12); } catch (_error) {}
}

function readRaw(dataTransfer) {
  try {
    const custom = dataTransfer?.getData?.(COMPUTER_DRAG_TYPE);
    if (custom) return custom;
  } catch (_error) {}
  return '';
}

export function readComputerDragPayload(dataTransfer) {
  const raw = readRaw(dataTransfer);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.kind === 'tracks' && Array.isArray(parsed.items)) return parsed;
    } catch (_error) {}
  }
  return activePayload?.kind === 'tracks' ? activePayload : null;
}

export function peekComputerDragPayload() {
  return activePayload?.kind === 'tracks' ? activePayload : null;
}

/** The custom type is visible even while drag data is protected. */
export function isInternalComputerDrag(dataTransfer) {
  return activePayload?.kind === 'tracks' || Array.from(dataTransfer?.types || []).includes(COMPUTER_DRAG_TYPE);
}

/** Stop an internal Computer drag from inserting its payload into a text field. */
export function blockComputerDragOnField(event) {
  const tag = event?.target?.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;
  if (!isInternalComputerDrag(event.dataTransfer)) return false;
  event.preventDefault?.();
  event.stopPropagation?.();
  try { if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'; } catch (_error) {}
  return true;
}

export function clearComputerDragPayload() {
  activePayload = null;
  dragBadge?.remove?.();
  dragBadge = null;
}

function childList(children) {
  if (!children) return [];
  if (typeof children.values === 'function') return [...children.values()];
  if (Array.isArray(children)) return children;
  return [];
}

function collectTracks(item) {
  if (!item || typeof item !== 'object') return [];
  if (Array.isArray(item.tracks)) return item.tracks;
  if (Array.isArray(item.entries) && Number.isFinite(Number(item.start)) && Number.isFinite(Number(item.end))) {
    return item.entries.slice(Number(item.start), Number(item.end));
  }
  if (Array.isArray(item.entries) && item.entries.some((entry) => entry && entry.id != null)) return item.entries;
  if (Array.isArray(item.files) || item.children) {
    const out = [];
    const seen = new Set();
    const pending = [item];
    while (pending.length) {
      const node = pending.pop();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      for (const entry of node.files || []) out.push(entry);
      for (const child of childList(node.children).reverse()) pending.push(child);
    }
    if (out.length) return out;
  }
  if (item.entry) return [item.entry];
  if (item.id != null && item.kind) return [item];
  return [];
}

export function tracksInCollection(item) {
  const out = [];
  const seen = new Set();
  for (const entry of collectTracks(item)) {
    if (!entry || entry.id == null || entry.error || isAudioSnippet(entry)) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

export function collectionDragPayload(item) {
  const tracks = tracksInCollection(item);
  const name = String(item?.title || item?.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return {
    kind: 'tracks',
    ...(name ? { name } : {}),
    items: tracks.map((entry) => {
      const row = { key: entry.playlistKey || entry.id, ref: entry.id };
      const cue = cueTimingFields(entry);
      if (cue) Object.assign(row, cue);
      return row;
    }),
    count: tracks.length,
  };
}

export function attachCollectionDrag(node, getItem) {
  if (!node) return;
  node.draggable = true;
  node.addEventListener('dragstart', (event) => {
    event.stopPropagation?.();
    writeComputerDrag(event, collectionDragPayload(typeof getItem === 'function' ? getItem() : getItem));
  });
}

export function dragItemFromEntry(entry, key) {
  const item = { key: key ?? entry?.playlistKey ?? entry?.id, ref: entry?.id };
  const cue = cueTimingFields(entry);
  if (cue) Object.assign(item, cue);
  return item;
}

/**
 * Move `keys` as one block to `toIndex` (insert-before, in the original list).
 * A drop on the block's own span is a no-op so a reorder cannot duplicate rows.
 */
export function reorderKeyedList(items, keyOf, keys, toIndex) {
  const list = Array.isArray(items) ? items : [];
  const wanted = new Set(Array.isArray(keys) ? keys : []);
  if (!wanted.size) return { items: list, changed: false };
  const target = Number.isInteger(toIndex) ? Math.max(0, Math.min(list.length, toIndex)) : list.length;
  const moving = [];
  const kept = [];
  let before = 0;

  list.forEach((item, index) => {
    if (!wanted.has(keyOf(item))) {
      kept.push(item);
      return;
    }
    moving.push(item);
    if (index < target) before += 1;
  });
  if (!moving.length) return { items: list, changed: false };
  const at = target - before;
  const next = kept.slice(0, at).concat(moving, kept.slice(at));
  const changed = next.some((item, index) => item !== list[index]);
  return { items: next, changed };
}

/** Insert before the row, or after it when the pointer is on the lower half. */
export function computerRowInsertionIndex(row, clientY) {
  let node = row;
  while (node && node.tagName !== 'TR') node = node.parentElement;
  if (!node) return null;
  const raw = node.dataset?.index ?? node.getAttribute?.('data-index');
  if (raw == null || raw === '') return null;
  const index = Number(raw);
  if (!Number.isInteger(index) || index < 0) return null;
  const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
  const top = Number(rect?.top);
  const height = Number(rect?.height);
  const y = Number(clientY);
  if (Number.isFinite(top) && Number.isFinite(height) && height > 0 && Number.isFinite(y)) {
    return y >= top + (height / 2) ? index + 1 : index;
  }
  return index;
}
