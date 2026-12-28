import { isEqPresetDrag } from '../../lib/eq-quick-menu.js';
import {
  getState, isLocalFileFavorite, moveFavorite, favoriteGroupMoves, moveFavoriteGroup, moveFavoriteGroupTo,
} from '../../lib/state.js';
import { FAVORITES_SORT_MANUAL, normalizeFavoritesSort } from '../../lib/favorites-order.js';
import { startReorderScroll } from './reorder-scroll.js';
import { el } from './utils.js';
import { view, RENDER_LIMIT_INITIAL, RENDER_LIMIT_STEP, RENDER_WINDOW_MAX } from './state.js';
import { libraryPool } from './personal.js';
import { carriesFiles } from '../../lib/playlist-drop.js';
import { ui } from './shell-refs.js';

/* ============ Favorites "My order" controls ============ */

const MOVE_ACTIONS = [
  { direction: 'top', label: (title) => `Move ${title} to top`, tip: 'Move to top',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5h12M7 14l5-5 5 5M12 9v11"/></svg>' },
  { direction: 'up', label: (title) => `Move ${title} up`, tip: 'Move up',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>' },
  { direction: 'down', label: (title) => `Move ${title} down`, tip: 'Move down',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' },
  { direction: 'bottom', label: (title) => `Move ${title} to bottom`, tip: 'Move to bottom',
    icon: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 19h12M7 10l5 5 5-5M12 15V4"/></svg>' },
];

/** True when Favorites cards offer the move buttons ("My order" only). */
export function favoritesManualOrder() {
  return view.activeSource === 'favorites'
    && normalizeFavoritesSort(getState().settings.favoritesSort) === FAVORITES_SORT_MANUAL;
}

export const FAVORITE_DRAG_TYPE = 'application/x-worldmedia-favorite';

export function mountedCard(itemId) {
  const escape = globalThis.CSS?.escape;
  // A browser matches the attribute itself; reading each of the 300 cards from
  // script costs far more. Without CSS.escape the cards are walked instead.
  if (escape && typeof itemId === 'string' && ui.resultsHost?.querySelector) {
    return ui.resultsHost.querySelector(`:scope > .card[data-id="${escape(itemId)}"]`);
  }
  for (const card of ui.resultsHost?.children || []) {
    if (card.dataset?.id === itemId) return card;
  }
  return null;
}

// Keep drag state private to the grid. A move can synchronously cause the
// grid to render again, including while the pointer is still down.
export function createFavoriteReorder({ renderResults, updateSentinelStatus, filteredItemsForCurrentView }) {
  const favoriteSelection = new Set();
  let selectionAnchor = '';

  function syncSelectionNote() {
    // base.css lifts the undo toast above the note; a class on <body> replaces a
    // :has() that was checked again after every change anywhere in the page.
    globalThis.document?.body?.classList?.toggle('has-favorite-selection', Boolean(ui.favoriteSelection) && favoriteSelection.size > 0);
    if (!ui.favoriteSelection) return;
    ui.favoriteSelection.hidden = favoriteSelection.size === 0;
    const text = favoriteSelection.size ? `${favoriteSelection.size} selected` : '';
    if (ui.favoriteSelectionCount.textContent !== text) ui.favoriteSelectionCount.textContent = text;
  }

  function clearFavoriteSelection() {
    selectionAnchor = '';
    if (!favoriteSelection.size) return;
    favoriteSelection.clear();
    syncFavoriteSelection();
  }

  function resetFavoriteReorder() {
    endFavoriteDrag(false);
    clearFavoriteSelection();
  }

  function syncFavoriteSelection() {
    syncSelectionNote();
    const moves = favoriteSelection.size ? favoriteGroupMoves([...shownFavoritePositions.keys()], favoriteSelection) : null;
    for (const card of ui.resultsHost?.children || []) {
      const id = card.dataset?.id;
      if (shownFavoritePositions.has(id)) syncCardSelection(card, id, moves);
    }
  }

  function syncCardSelection(card, id, moves) {
    const index = shownFavoritePositions.get(id);
    const selected = favoriteSelection.has(id);
    card.classList.toggle('is-reorder-selected', selected);
    setAttributeIfChanged(card, 'aria-selected', String(selected));
    if (selected) setAttributeIfChanged(card.__open, 'aria-description', 'Selected for moving');
    else card.__open?.removeAttribute('aria-description');
    const buttons = card.__orderControls?.__buttons;
    if (!buttons) return;
    const title = card.__item?.title || 'Untitled';
    for (const { direction, label } of MOVE_ACTIONS) {
      const forward = direction === 'down' || direction === 'bottom';
      const canMove = selected ? Boolean(moves?.[direction])
        : forward ? index < shownFavoritePositions.size - 1 : index > 0;
      setMoveEnabled(buttons[direction], canMove);
      setAttributeIfChanged(buttons[direction], 'aria-label', label(selected && favoriteSelection.size > 1 ? 'selected favorites' : title));
    }
  }

  /** Write an attribute only when its value differs. Every write is a DOM
   *  mutation, and this runs for each card on every selection change. */
  function setAttributeIfChanged(node, name, value) {
    if (node && node.getAttribute?.(name) !== value) node.setAttribute(name, value);
  }

  function selectFavoriteCard(event, id) {
    const index = shownFavoritePositions.get(id);
    if (!favoritesManualOrder() || index === undefined) {
      clearFavoriteSelection();
      return false;
    }
    if (!event?.ctrlKey && !event?.shiftKey) {
      clearFavoriteSelection();
      selectionAnchor = id;
      return false;
    }
    const anchor = shownFavoritePositions.get(selectionAnchor);
    if (event.shiftKey) {
      if (!event.ctrlKey) favoriteSelection.clear();
      const start = Math.min(anchor ?? index, index);
      const end = Math.max(anchor ?? index, index);
      for (const [candidate, position] of shownFavoritePositions) {
        if (position >= start && position <= end) favoriteSelection.add(candidate);
      }
    } else if (favoriteSelection.has(id)) favoriteSelection.delete(id);
    else favoriteSelection.add(id);
    selectionAnchor = id;
    syncFavoriteSelection();
    return true;
  }

  function buildOrderControls(item, card) {
    const title = item.title || 'Untitled';
    const group = el('div', { className: 'card-order' });
    group.__buttons = {};
    for (const action of MOVE_ACTIONS) {
      const button = el('button', {
        className: 'card-order-btn',
        attrs: { type: 'button', 'data-move': action.direction, 'aria-label': action.label(title), title: action.tip },
        html: action.icon,
        on: { click: (event) => {
          event.stopPropagation();
          onMoveFavorite((card?.__item || item).id, action.direction, button);
        } },
      });
      group.__buttons[action.direction] = button;
      group.appendChild(button);
    }
    return group;
  }

  function setMoveEnabled(button, enabled) {
    if (!button) return;
    if (enabled) button.removeAttribute('aria-disabled');
    else setAttributeIfChanged(button, 'aria-disabled', 'true');
  }

  /* The nearest visible card marks an insertion point in "My order".
     The results pane also accepts drops in its padding and empty space. */

  const boundDragScrollers = new WeakSet();
  let favoriteDrag = null;
  let shownFavoritePositions = new Map(); // id -> place in the shown order

  function prepareFavoriteOrder(filtered, sameCollection, signatureChanged) {
    if (!sameCollection || !favoritesManualOrder()) clearFavoriteSelection();
    const ordered = favoritesManualOrder() ? filtered.filter((item) => !isLocalFileFavorite(item)) : [];
    shownFavoritePositions = new Map(ordered.map((item, index) => [item.id, index]));
    for (const id of favoriteSelection) {
      if (!shownFavoritePositions.has(id)) favoriteSelection.delete(id);
    }
    if (!shownFavoritePositions.has(selectionAnchor)) selectionAnchor = '';
    syncSelectionNote();
    if (favoriteDrag && (signatureChanged || !favoritesManualOrder()
        || [...favoriteDrag.ids].some((id) => !shownFavoritePositions.has(id)))) endFavoriteDrag(false);
    return ordered;
  }

  function favoriteDropRows() {
    const rows = [];
    for (const card of ui.resultsHost.children) {
      if (!shownFavoritePositions.has(card.dataset.id)) continue;
      const { top, bottom, left, right } = card.getBoundingClientRect();
      const entry = { card, left, right };
      const row = rows.at(-1);
      if (row && Math.abs(top - row.top) <= 4) {
        row.cards.push(entry);
        row.top = Math.min(row.top, top);
        row.bottom = Math.max(row.bottom, bottom);
      } else rows.push({ top, bottom, cards: [entry] });
    }
    return rows;
  }

  function nearestFavoriteDrop(x, y) {
    if (!favoriteDrag.rows || favoriteDrag.scrollTop !== favoriteDrag.scroller.scrollTop) {
      favoriteDrag.scrollTop = favoriteDrag.scroller.scrollTop;
      favoriteDrag.rows = favoriteDropRows();
    }
    const { rows } = favoriteDrag;
    const first = rows[0];
    const last = rows.at(-1);
    if (!first) return {};
    if (y < first.top) return { card: first.cards[0].card, place: 'before' };
    if (y >= last.bottom) return { card: last.cards.at(-1).card, place: 'after' };

    // Split each gap halfway between its adjacent rows, then find the nearest
    // card across that row. In one column the card's top and bottom halves apply.
    const row = rows.find((entry, i) => !rows[i + 1] || y <= (entry.bottom + rows[i + 1].top) / 2);
    const cards = row.cards;
    if (first.cards.length === 1) {
      return { card: cards[0].card, place: y < (row.top + row.bottom) / 2 ? 'before' : 'after' };
    }
    const entry = cards.find((card, i) => !cards[i + 1] || x <= (card.right + cards[i + 1].left) / 2);
    return { card: entry.card, place: x < (entry.left + entry.right) / 2 ? 'before' : 'after' };
  }

  function dragCardOf(target) {
    const card = target?.closest?.('.card[data-id]');
    return card && ui.resultsHost?.contains?.(card) ? card : null;
  }

  /** True while one of this page's favorite cards is being dragged. A drag
   *  that carries files (a playlist dropped on the window) never is. */
  function isFavoriteDrag(event) {
    return Boolean(favoriteDrag) && !isEqPresetDrag() && !carriesFiles(event?.dataTransfer);
  }

  function clearDropMark() {
    const marked = favoriteDrag?.marked;
    if (!marked) return;
    marked.classList.remove('drop-before', 'drop-after');
    favoriteDrag.marked = null;
    favoriteDrag.place = '';
  }

  function endFavoriteDrag(restoreWindow = true) {
    if (!favoriteDrag) return;
    clearDropMark();
    const { card, limit, scroller, stopScroll } = favoriteDrag;
    stopScroll?.();
    card.classList.remove('is-dragging');
    favoriteDrag = null;
    if (!restoreWindow || !limit) return;

    // Return to the bounded render window around the part of the list reached.
    const top = scroller.getBoundingClientRect().top;
    const anchor = [...ui.resultsHost.children].find((node) => node.getBoundingClientRect().bottom > top);
    const index = shownFavoritePositions.get(anchor?.dataset.id);
    const offset = anchor?.getBoundingClientRect().top;
    if (index !== undefined) view.renderStart = Math.max(0, index - Math.floor(view.renderLimit / 3));
    renderResults();
    const mounted = anchor && mountedCard(anchor.dataset.id);
    if (mounted) scroller.scrollTop += mounted.getBoundingClientRect().top - offset;
    updateSentinelStatus();
  }

  function canExtendFavoriteDrag(speed) {
    const start = view.renderStart;
    const limit = favoriteDrag.limit ?? view.renderLimit;
    return speed < 0 ? start > 0 : start + limit < shownFavoritePositions.size;
  }

  function extendFavoriteDrag(speed) {
    // Grow the mounted slice during the drag so the native source stays in the DOM.
    const { scroller } = favoriteDrag;
    const anchor = ui.resultsHost.children[0];
    const top = anchor.getBoundingClientRect().top;
    const start = view.renderStart;
    const limit = favoriteDrag.limit ?? view.renderLimit;
    if (speed < 0) view.renderStart = Math.max(0, start - RENDER_LIMIT_STEP);
    const added = speed < 0 ? start - view.renderStart
      : Math.min(RENDER_LIMIT_STEP, shownFavoritePositions.size - start - limit);
    favoriteDrag.limit = limit + added;
    renderResults();
    if (speed < 0) scroller.scrollTop += anchor.getBoundingClientRect().top - top;
  }

  function onFavoriteDragStart(event) {
    if (isEqPresetDrag() || carriesFiles(event.dataTransfer)) return;
    const card = dragCardOf(event.target);
    if (!card || card.getAttribute('draggable') !== 'true' || !favoritesManualOrder()) return;
    const id = (card.__item?.id) || card.dataset.id;
    endFavoriteDrag();
    const host = ui.resultsHost;
    const scroller = host.parentNode;
    const ids = favoriteSelection.has(id) ? new Set(favoriteSelection) : new Set([id]);
    favoriteDrag = { id, ids, card, marked: null, place: '', scroller, limit: null, rows: null };
    favoriteDrag.stopScroll = startReorderScroll(scroller, {
      refresh(point, target) {
        favoriteDrag.rows = null;
        if (scroller.contains(target)) markFavoriteDrop(point.x, point.y);
        else clearDropMark();
      },
      leave: clearDropMark,
      end: () => endFavoriteDrag(),
      canExtend: canExtendFavoriteDrag,
      extend: extendFavoriteDrag,
    });
    try {
      event.dataTransfer.setData(FAVORITE_DRAG_TYPE, id);
      event.dataTransfer.effectAllowed = 'move';
    } catch (_) { /* the drag still works inside the page */ }
    card.classList.add('is-dragging');
  }

  /* Accept both events so entering a child of the pane keeps the move cursor. */
  function onFavoriteDragOver(event) {
    if (!isFavoriteDrag(event)) return; // files and anything else: not a reorder
    if (!favoritesManualOrder()) { clearDropMark(); return; }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    markFavoriteDrop(event.clientX, event.clientY);
  }

  function markFavoriteDrop(x, y) {
    const { card, place } = nearestFavoriteDrop(x, y);
    if (!card) { clearDropMark(); return; }
    if (favoriteDrag.marked === card && favoriteDrag.place === place) return;
    clearDropMark();
    card.classList.add(place === 'before' ? 'drop-before' : 'drop-after');
    favoriteDrag.marked = card;
    favoriteDrag.place = place;
  }

  function onFavoriteDragLeave(event) {
    if (favoriteDrag && event.relatedTarget && !favoriteDrag.scroller.contains(event.relatedTarget)) clearDropMark();
  }

  function onFavoriteDrop(event) {
    if (!isFavoriteDrag(event)) return;
    if (favoriteDrag.scrollTop !== favoriteDrag.scroller.scrollTop) favoriteDrag.rows = null;
    const { card, place } = nearestFavoriteDrop(event.clientX, event.clientY);
    const { id, ids, scroller } = favoriteDrag;
    const hadExpanded = Boolean(favoriteDrag.limit);
    const targetId = card?.dataset?.id || '';
    const scrollBefore = scroller.scrollTop;
    event.preventDefault();
    if (!card) {
      endFavoriteDrag(true);
      return;
    }
    const dropTargetTop = card.getBoundingClientRect().top;
    const prevRenderStart = view.renderStart;
    const anchor = hadExpanded
      ? [...ui.resultsHost.children].find((node) => node.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top)
      : null;
    const anchorTop = anchor?.getBoundingClientRect().top;
    endFavoriteDrag(false);
    const moved = onDropFavorite(id, targetId, place, ids);
    if (moved) {
      const droppedIndex = shownFavoritePositions.get(id);
      if (droppedIndex !== undefined
          && (droppedIndex < view.renderStart || droppedIndex >= view.renderStart + view.renderLimit)) {
        view.renderStart = Math.max(0, droppedIndex - Math.floor(view.renderLimit / 3));
        renderResults();
        updateSentinelStatus();
      }
      if (view.renderStart !== prevRenderStart) {
        const droppedCard = mountedCard(id);
        if (droppedCard) scroller.scrollTop += droppedCard.getBoundingClientRect().top - dropTargetTop;
      } else {
        scroller.scrollTop = scrollBefore;
      }
    } else if (hadExpanded) {
      const index = shownFavoritePositions.get(anchor?.dataset.id);
      if (index !== undefined) view.renderStart = Math.max(0, index - Math.floor(view.renderLimit / 3));
      renderResults();
      const mounted = anchor && mountedCard(anchor.dataset.id);
      if (mounted && anchorTop != null) scroller.scrollTop += mounted.getBoundingClientRect().top - anchorTop;
      updateSentinelStatus();
    }
  }

  function bindFavoriteDrag(scroller) {
    if (!scroller?.addEventListener || boundDragScrollers.has(scroller)) return;
    boundDragScrollers.add(scroller);
    scroller.addEventListener('dragstart', onFavoriteDragStart);
    scroller.addEventListener('dragenter', onFavoriteDragOver);
    scroller.addEventListener('dragover', onFavoriteDragOver);
    scroller.addEventListener('dragleave', onFavoriteDragLeave);
    scroller.addEventListener('drop', onFavoriteDrop);
    scroller.addEventListener('dragend', endFavoriteDrag);
  }

  /** A card was dropped on another card in the filtered order. */
  function onDropFavorite(itemId, targetId, place,
    ids = favoriteSelection.has(itemId) ? favoriteSelection : new Set([itemId])) {
    if (!favoritesManualOrder() || (place !== 'before' && place !== 'after')) return false;
    const order = filteredItemsForCurrentView(libraryPool()).map((item) => item.id);
    const at = order.indexOf(targetId);
    const shown = new Set(order);
    if (at < 0 || !shown.has(itemId)) return false;

    // The marked slot survives removal of the selected cards. If its card is
    // itself selected, anchor to an unselected card alongside that slot.
    if (ids.has(targetId)) {
      const next = order.slice(at + 1).find((id) => !ids.has(id));
      if (next) return moveFavoriteGroupTo(ids, next, 'before', shown);
      const previous = order.slice(0, at).findLast((id) => !ids.has(id));
      return previous ? moveFavoriteGroupTo(ids, previous, 'after', shown) : false;
    }
    return moveFavoriteGroupTo(ids, targetId, place, shown);
  }

  function setCardDraggable(card, draggable) {
    if (draggable) {
      if (card.getAttribute('draggable') !== 'true') card.setAttribute('draggable', 'true');
      card.classList.add('is-draggable');
    } else if (card.hasAttribute?.('draggable')) {
      card.removeAttribute('draggable');
      card.classList.remove('is-draggable', 'is-dragging', 'drop-before', 'drop-after');
    }
  }

  /** Add or remove each mounted card's move buttons for the current sort, and
   *  disable the ones that cannot move: up/top for the first item shown, down
   *  for the last. aria-disabled (not `disabled`) keeps a button focusable, so
   *  focus can stay on it after its card reaches the top or bottom. */
  function syncFavoriteOrderControls(ordered) {
    if (!ui.resultsHost?.children) return;
    const positions = shownFavoritePositions;
    const moves = favoriteSelection.size ? favoriteGroupMoves([...positions.keys()], favoriteSelection) : null;
    const hideButtons = getState().settings?.hideFavoriteMoveButtons === true;
    if (favoritesManualOrder()) bindFavoriteDrag(ui.resultsHost.parentNode);
    for (const card of ui.resultsHost.children) {
      const id = card.dataset?.id;
      if (!id) continue;
      // Cards can be dragged into place in "My order" only.
      if (typeof card.setAttribute === 'function') setCardDraggable(card, positions.has(id));
      let controls = card.__orderControls || null;
      if (!positions.has(id)) {
        card.removeAttribute?.('aria-selected');
        card.__open?.removeAttribute('aria-description');
        card.classList.remove('is-reorder-selected');
        if (controls) {
          controls.remove();
          card.__orderControls = null;
          card.classList.remove('has-order-controls');
        }
        continue;
      }
      if (hideButtons) {
        if (controls) {
          controls.remove();
          card.__orderControls = null;
          card.classList.remove('has-order-controls');
        }
      } else if (!controls) {
        const item = ordered[positions.get(id)];
        if (!item) continue;
        controls = buildOrderControls(item, card);
        card.__orderControls = controls;
        const star = card.__star;
        if (star && typeof card.insertBefore === 'function') card.insertBefore(controls, star);
        else card.appendChild(controls);
        card.classList.add('has-order-controls');
      }
      syncCardSelection(card, id, moves);
    }
  }

  /** Keep the moved favorite inside the render window, so its card (and the
   *  button that was pressed) stays mounted after a move across the window edge. */
  function revealFilteredItem(itemId) {
    const filtered = filteredItemsForCurrentView(libraryPool());
    const index = filtered.findIndex((item) => item.id === itemId);
    if (index < 0) return;
    const limit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
    const start = view.renderStart || 0;
    if (index >= start && index < start + limit) return;
    view.renderStart = index < start ? index : Math.max(0, index - limit + 1);
    renderResults();
    updateSentinelStatus();
  }

  /** A move button was pressed: move the favorite among the items the user can
   *  see, then keep focus on the same button of the same card. */
  function onMoveFavorite(itemId, direction, button = null) {
    if (button?.getAttribute?.('aria-disabled') === 'true' || !favoritesManualOrder()) return false;
    const visibleIds = filteredItemsForCurrentView(libraryPool()).map((item) => item.id);
    // The Library re-renders on the favorites-change event this sends.
    const changed = favoriteSelection.has(itemId)
      ? moveFavoriteGroup(favoriteSelection, direction, { visibleIds })
      : moveFavorite(itemId, direction, { visibleIds });
    if (!changed) return false;
    if (!mountedCard(itemId)) revealFilteredItem(itemId);
    const target = mountedCard(itemId)?.__orderControls?.__buttons?.[direction];
    if (target && globalThis.document?.activeElement !== target) target.focus?.({ preventScroll: true });
    // Up and down stay next to where they were. "Move to top" and "Move to
    // bottom" can leave the list behind, so bring the card (and the focused
    // button) just into view.
    if (direction === 'top' || direction === 'bottom') target?.scrollIntoView?.({ block: 'nearest' });
    return true;
  }

  return {
    clearFavoriteSelection, resetFavoriteReorder, selectFavoriteCard,
    onDropFavorite, onMoveFavorite, revealFilteredItem, prepareFavoriteOrder, syncFavoriteOrderControls,
    isDragging: () => Boolean(favoriteDrag),
    get draggedCard() { return favoriteDrag?.card; },
    get dragLimit() { return favoriteDrag?.limit; },
    invalidateDropRows() { if (favoriteDrag) favoriteDrag.rows = null; },
  };
}
