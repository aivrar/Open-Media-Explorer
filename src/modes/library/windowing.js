import { view, RENDER_LIMIT_INITIAL, RENDER_LIMIT_STEP, RENDER_WINDOW_MAX } from './state.js';
import { libraryPool } from './personal.js';
import { ui } from './shell-refs.js';
import { mountedCard } from './favorite-reorder.js';
import { filteredItemsForCurrentView } from './filtering.js';
import { updateSentinelStatus } from './status.js';

/* ============ Sliding the render window ============ */

// Only RENDER_WINDOW_MAX cards stay mounted, so a long list is shown through a
// window that slides over it. A slide drops cards at one end and mounts others
// at the other; the card the user is looking at is pinned to the same screen
// pixel across it, so scrolling flows on as if every card were mounted.
//
// Each slide puts the user's card in the middle of the new window, which leaves
// about half a window of cards on both sides. A slide moves at least this many
// cards, and at most RENDER_LIMIT_STEP.
const WINDOW_SLIDE_MIN = 40;
// The window slides back while this much of the grid (px) is still hidden above
// the top of the viewport, so the earlier cards are mounted before they are seen.
const WINDOW_REWIND_ZONE_PX = 800;

export function createRenderWindow({ renderResults, isDragging }) {
  // The scroll offset the last slide or scroll event left. Only upward travel
  // from this offset (the user's own, not the correction a slide applies) can
  // slide the window back, so the two edges can never hand the window to each
  // other.
  let settledScroll = { scroller: null, top: 0 };

  function settleScroll(scroller) {
    settledScroll = { scroller, top: scroller.scrollTop };
  }

  /** The mounted cards inside the viewport with their screen position. A card
   *  counts only when the DOM still holds the item the filtered list has there. */
  function viewportWindowCards(filtered, start, scroller) {
    const bounds = scroller?.getBoundingClientRect?.();
    const found = [];
    if (!bounds) return found;
    const middle = (bounds.top + bounds.bottom) / 2;
    const cards = ui.resultsHost.children;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const id = card.dataset?.id;
      if (!id || filtered[start + i]?.id !== id) continue;
      const rect = card.getBoundingClientRect?.();
      if (!rect) continue;
      if (rect.top >= bounds.bottom) break; // the rest are below the viewport
      if (rect.bottom <= bounds.top) continue;
      found.push({ id, index: start + i, top: rect.top, away: Math.abs((rect.top + rect.bottom) / 2 - middle) });
    }
    return found;
  }

  function nearestToMiddle(cards) {
    let best = null;
    for (const entry of cards) if (!best || entry.away < best.away) best = entry;
    return best;
  }

  /** Move the window forward (direction > 0) or back (direction < 0) over the
   *  filtered list. Returns false when there is nowhere to move. */
  function slideRenderWindow(direction) {
    if (isDragging()) return false;
    const filtered = filteredItemsForCurrentView(libraryPool());
    const limit = Math.min(RENDER_WINDOW_MAX, view.renderLimit || RENDER_LIMIT_INITIAL);
    const start = view.renderStart || 0;
    const maxStart = Math.max(0, filtered.length - limit);
    if (direction > 0 ? start >= maxStart : start <= 0) return false;

    const scroller = ui.resultsHost?.parentNode;
    const seen = viewportWindowCards(filtered, start, scroller);
    const focus = nearestToMiddle(seen);
    const centred = focus ? focus.index - Math.floor(limit / 2) : null;
    let next;
    if (direction > 0) {
      // Without a card to hold on to (a hidden pane), take a whole step.
      const wanted = centred ?? start + RENDER_LIMIT_STEP;
      next = Math.max(start + WINDOW_SLIDE_MIN, Math.min(start + RENDER_LIMIT_STEP, wanted));
    } else {
      const wanted = centred ?? start - RENDER_LIMIT_STEP;
      next = Math.max(0, Math.min(start - WINDOW_SLIDE_MIN, Math.max(start - RENDER_LIMIT_STEP, wanted)));
    }
    view.renderStart = Math.min(maxStart, next);

    // Hold the card nearest the middle of the viewport that is still mounted.
    const anchor = nearestToMiddle(seen.filter(({ index }) => index >= view.renderStart
      && index < view.renderStart + limit));
    renderResults();
    const rect = anchor && mountedCard(anchor.id)?.getBoundingClientRect?.();
    if (rect && Math.abs(rect.top - anchor.top) > 0.5) scroller.scrollTop += rect.top - anchor.top;
    if (scroller) settleScroll(scroller);
    updateSentinelStatus();
    // The bottom sentinel only reports a change. When a tall viewport still has
    // it in range after a forward slide, ask again so the next slide follows.
    if (direction > 0 && view.infiniteObserver && ui.sentinel) {
      try {
        view.infiniteObserver.unobserve(ui.sentinel);
        view.infiniteObserver.observe(ui.sentinel);
      } catch (_) { /* the next scroll asks again */ }
    }
    return true;
  }

  /** Bump the render window so more cards mount. Called from the sentinel
   *  observer when the user scrolls near the current bottom of the list. The
   *  card in view stays where it is on screen; the new cards appear below it.
   *  Returns true if there were unrendered items to expose; the sentinel
   *  observer uses that to decide whether to also fetch more from upstream. */
  function expandRenderWindow() {
    return slideRenderWindow(1);
  }

  /** Slide the window back over earlier cards, holding the card in view where it
   *  is. Scrolling up does this by itself (onResultsScroll); the "Show earlier
   *  items" button is the same move for the keyboard. */
  function rewindRenderWindow() {
    return slideRenderWindow(-1);
  }

  /** The results scroller moved: when the user is scrolling up towards the first
   *  mounted card, slide the window back before they get there. */
  function onResultsScroll() {
    const scroller = ui.resultsHost?.parentNode;
    if (!scroller) return;
    const top = scroller.scrollTop;
    const before = settledScroll.scroller === scroller ? settledScroll.top : top;
    settledScroll = { scroller, top };
    if (top >= before || (view.renderStart || 0) <= 0 || isDragging()) return;
    const hidden = scroller.getBoundingClientRect().top - ui.resultsHost.getBoundingClientRect().top;
    if (hidden <= WINDOW_REWIND_ZONE_PX) slideRenderWindow(-1);
  }

  /** Wheeling up from the very top of a window that has earlier cards moves no
   *  scroll offset, so no scroll event follows: slide back on the wheel itself. */
  function onResultsWheel(event) {
    const scroller = ui.resultsHost?.parentNode;
    if (!scroller || !(event?.deltaY < 0) || scroller.scrollTop > 0) return;
    if ((view.renderStart || 0) > 0) slideRenderWindow(-1);
  }

  return { expandRenderWindow, rewindRenderWindow, onResultsScroll, onResultsWheel };
}
