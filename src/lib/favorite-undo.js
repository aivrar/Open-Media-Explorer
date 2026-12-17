/**
 * Lightweight Undo toast for favorite removals.
 *
 * Captures category assignments and custom names before `favorites-change`
 * prunes them, so clicking Undo puts a removed favorite back in its exact
 * order with its categories, custom name, and per-station EQ intact.
 */

import { isFavorite, restoreFavoriteEntries, subscribe } from './state.js';
import { addFavoriteToGroup, favoriteGroupsSnapshot } from './favorite-groups.js';
import { favoriteNamesSnapshot } from './favorite-names.js';
import { renameFavorite } from './favorite-rename.js';

export const FAVORITE_UNDO_TIMEOUT_MS = 8000;

export function createFavoriteUndoManager({
  timeoutMs = FAVORITE_UNDO_TIMEOUT_MS,
  onShow = () => {},
  onHide = () => {},
  onError = null,
} = {}) {
  let stagedMeta = new Map();
  let pending = null; // { entries, meta }
  let timer = 0;
  let paused = false;
  let restoring = false;

  function clearTimer() {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
  }

  function scheduleAutoHide() {
    clearTimer();
    if (!pending || paused || !(timeoutMs > 0)) return;
    timer = setTimeout(() => {
      timer = 0;
      pending = null;
      onHide();
    }, timeoutMs);
  }

  function pauseTimer() {
    paused = true;
    clearTimer();
  }

  function resumeTimer() {
    if (!paused) return;
    paused = false;
    scheduleAutoHide();
  }

  function dismiss() {
    clearTimer();
    paused = false;
    if (!pending) return;
    pending = null;
    onHide();
  }

  function undo() {
    if (!pending) return { restored: 0, failed: false };
    const { entries, meta } = pending;
    clearTimer();
    restoring = true;
    let result;
    try {
      result = restoreFavoriteEntries(entries);
    } finally {
      restoring = false;
    }
    if (result.failed) {
      const msg = 'Could not restore favorites. Click Undo to retry.';
      if (typeof onError === 'function') onError(msg);
      else onShow({ label: msg, count: entries.length, error: true });
      scheduleAutoHide();
      return result;
    }
    for (const entry of entries) {
      const id = entry?.item?.id;
      if (!id || !isFavorite(id)) continue;
      const saved = meta.get(id);
      if (!saved) continue;
      for (const groupId of saved.groups) addFavoriteToGroup(id, groupId);
      if (saved.customName) renameFavorite(id, saved.customName);
    }
    dismiss();
    return result;
  }

  function formatLabel(entries, meta) {
    if (entries.length === 1) {
      const item = entries[0]?.item;
      const custom = item?.id ? meta.get(item.id)?.customName : '';
      const rawTitle = String(custom || item?.title || 'Favorite').trim();
      const title = rawTitle.length > 48 ? `${rawTitle.slice(0, 47)}\u2026` : rawTitle;
      return `Removed "${title}" from Favorites`;
    }
    return `Removed ${entries.length} favorites`;
  }

  const offBefore = subscribe('favorites-before-remove', ({ entries } = {}) => {
    stagedMeta = new Map();
    if (!Array.isArray(entries) || entries.length === 0) return;
    const groupsSnap = favoriteGroupsSnapshot();
    const namesSnap = favoriteNamesSnapshot();
    for (const entry of entries) {
      const id = entry?.item?.id;
      if (!id) continue;
      stagedMeta.set(id, {
        groups: [...groupsSnap.groupsOf(id)],
        customName: namesSnap.names.get(id) || '',
      });
    }
  });

  const offRemoved = subscribe('favorites-removed', ({ entries } = {}) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const meta = stagedMeta;
    stagedMeta = new Map();
    clearTimer();
    paused = false;
    pending = { entries, meta };
    onShow({ label: formatLabel(entries, meta), count: entries.length });
    scheduleAutoHide();
  });

  const offCleared = subscribe('favorites-cleared', () => {
    stagedMeta = new Map();
    dismiss();
  });

  const offChange = subscribe('favorites-change', () => {
    if (!pending || restoring) return;
    const stillMissing = pending.entries.some((entry) => entry?.item?.id && !isFavorite(entry.item.id));
    if (!stillMissing) dismiss();
  });

  function destroy() {
    dismiss();
    stagedMeta = new Map();
    offBefore();
    offRemoved();
    offCleared();
    offChange();
  }

  return {
    undo,
    dismiss,
    pauseTimer,
    resumeTimer,
    destroy,
    hasPending: () => Boolean(pending),
  };
}

let mountedUndo = null;

export function initFavoriteUndoToast({ doc = globalThis.document } = {}) {
  if (!doc?.body || mountedUndo) return mountedUndo;
  const root = doc.createElement('div');
  root.className = 'favorite-undo-toast';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.hidden = true;

  const text = doc.createElement('span');
  text.className = 'favorite-undo-text';

  const undoBtn = doc.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'btn favorite-undo-btn';
  undoBtn.textContent = 'Undo';

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'favorite-undo-close';
  closeBtn.textContent = '\u00d7';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.title = 'Dismiss';

  root.append(text, undoBtn, closeBtn);
  doc.body.appendChild(root);

  // A native showModal() makes even high-z-index body siblings inert.
  // Follow the open dialog only for the lifetime of a visible toast.
  function placeToast() {
    const dialogs = doc.querySelectorAll?.('dialog:modal');
    // Hit testing the backdrop identifies the topmost modal even when
    // multiple dialogs were opened in the reverse of document order.
    const top = doc.elementFromPoint?.(0, 0)?.closest?.('dialog:modal');
    const host = top || dialogs?.[dialogs.length - 1] || doc.body;
    if (root.parentNode !== host) host.appendChild(root);
  }
  const Observer = doc.defaultView?.MutationObserver;
  const layers = Observer && new Observer(placeToast);
  const keepModalOpen = event => event.stopPropagation();
  root.addEventListener('pointerdown', keepModalOpen);
  root.addEventListener('mousedown', keepModalOpen);
  root.addEventListener('click', keepModalOpen);

  const manager = createFavoriteUndoManager({
    onShow: ({ label }) => {
      placeToast();
      layers?.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
      text.textContent = label;
      root.hidden = false;
    },
    onHide: () => {
      layers?.disconnect();
      root.hidden = true;
      if (root.parentNode !== doc.body) doc.body.appendChild(root);
      text.textContent = '';
    },
  });

  const onEnter = () => { manager.pauseTimer(); };
  const onLeave = () => {
    if (doc.activeElement && root.contains(doc.activeElement)) return;
    manager.resumeTimer();
  };
  const onFocusIn = () => { manager.pauseTimer(); };
  const onFocusOut = (event) => {
    if (event?.relatedTarget && root.contains(event.relatedTarget)) return;
    manager.resumeTimer();
  };

  root.addEventListener('pointerenter', onEnter);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);

  undoBtn.addEventListener('click', () => { manager.undo(); });
  closeBtn.addEventListener('click', () => { manager.dismiss(); });

  mountedUndo = {
    ...manager,
    element: root,
    destroy() {
      root.removeEventListener('pointerenter', onEnter);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      layers?.disconnect();
      root.removeEventListener('pointerdown', keepModalOpen);
      root.removeEventListener('mousedown', keepModalOpen);
      root.removeEventListener('click', keepModalOpen);
      manager.destroy();
      root.remove();
      if (mountedUndo?.element === root) mountedUndo = null;
    },
  };
  return mountedUndo;
}
