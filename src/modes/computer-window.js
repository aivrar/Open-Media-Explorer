export function computerWindow(count, stride, height, scrollTop, columns = 1, overscan = 1) {
  if (!(columns > 0 && stride > 0)) return { start: 0, end: 0, total: 0 };
  const total = Math.ceil(count / columns) * stride;
  if (height <= 0 || count === 0) return { start: 0, end: 0, total };
  const top = Math.max(0, Math.min(scrollTop, total - height));
  const start = Math.max(0, Math.floor(top / stride) - overscan) * columns;
  const end = Math.min(count, (Math.ceil((top + height) / stride) + overscan) * columns);
  return { start, end, total };
}

export function computerAnchorTop(rowTop, offset, rowSize, extent, scrollSize) {
  const bottomAligned = rowTop + rowSize - extent;
  const first = Math.min(rowTop, bottomAligned);
  const last = Math.max(rowTop, bottomAligned);
  const top = Math.max(first, Math.min(rowTop - offset, last));
  return Math.max(0, Math.min(top, scrollSize - extent));
}

export function mountComputerWindow(viewport, list, {
  stride, columnWidth, columnGap = 0, headerHeight = 0, horizontalStride = () => 0, overscan,
  makeRow, rowKind, indexOfKey, placeWindow, endMarker = null, canFocus = () => true,
  doc = viewport.ownerDocument, win = doc.defaultView,
  requestFrame = win?.requestAnimationFrame?.bind(win),
  cancelFrame = win?.cancelAnimationFrame?.bind(win),
  ResizeObserver = win?.ResizeObserver,
}) {
  const nodes = new Map();
  const listeners = new AbortController();
  let count = 0;
  let columns = 1;
  let extent = 0;
  let step = 0;
  let horizontal = false;
  const position = () => viewport[horizontal ? 'scrollLeft' : 'scrollTop'] || 0;
  const scrollTo = (top) => { viewport[horizontal ? 'scrollLeft' : 'scrollTop'] = top; };
  // The same end computerAnchorTop uses. The sticky header is in the scroll
  // height and is taken back out of extent, so it cancels; a card grid's
  // trailing gap is columnGap. A saved place is not clamped here: a missing
  // anchor keeps its pixel offset, and a short list may restore a few pixels.
  const scrollLimit = () => Math.max(0, Math.ceil(count / columns) * step - columnGap - extent);
  // The last place set on purpose (a restored anchor, an A-Z jump): the row
  // holding `index` sits `offset` px below the top edge. While the list is
  // still where that left it, a change of columns puts the same row back.
  let placed = null;
  let lastTop = 0;
  let hiddenPlace = null;
  let active = -1;
  let frame = null;
  let focused = false;
  let focusedStar = false;
  let rendered;
  const recycled = new Map();

  function remove(index, row) {
    if (row.focusable !== false && row.node.contains(doc.activeElement)) {
      focused = true;
      focusedStar = doc.activeElement === row.star;
    }
    row.dispose?.();
    row.node.remove();
    nodes.delete(index);
    if (row.kind != null) {
      if (!recycled.has(row.kind)) recycled.set(row.kind, []);
      recycled.get(row.kind).push(row);
    }
  }

  function nearestRow(index) {
    const total = rendered?.total || 0;
    const top = Math.max(0, Math.min(position(), total - extent));
    const start = Math.floor(top / step) * columns;
    const end = Math.ceil((top + extent) / step) * columns;
    let best = -1;
    let distance = Infinity;
    for (const [candidate, row] of nodes) {
      if (row.focusable === false) continue;
      const outside = candidate < start || candidate >= end;
      const cost = Math.abs(candidate - index) + (outside ? count : 0);
      if (cost < distance) {
        best = candidate;
        distance = cost;
      }
    }
    return best;
  }

  function focus(index, preferStar = false) {
    const target = nodes.get(nearestRow(index));
    const star = target?.star;
    const control = preferStar && star && !star.hidden ? star : target?.focusNode || target?.node || viewport;
    control.focus({ preventScroll: true });
  }

  function draw(preferred = active, top) {
    const { start, end, total } = computerWindow(count, step, extent, top ?? position(), columns, overscan);
    if (rendered && rendered.start === start && rendered.end === end
      && rendered.total === total && rendered.columns === columns
      && rendered.horizontal === horizontal && rendered.step === step) {
      if (top != null && top !== position()) scrollTo(top);
      lastTop = position();
      return;
    }
    rendered = { start, end, total, columns, horizontal, step };
    for (const [index, row] of nodes) {
      if (index < start || index >= end) remove(index, row);
    }
    placeWindow(rendered);
    let next = endMarker;
    for (let index = end - 1; index >= start; index--) {
      let row = nodes.get(index);
      if (!row) {
        const kind = rowKind?.(index);
        const spare = recycled.get(kind)?.pop();
        row = makeRow(index, spare);
        row.kind = kind;
        if (!spare && row.focusable !== false) {
          const activate = () => {
            active = Number(row.node.dataset.index);
            setTabStops();
          };
          (row.focusNode || row.node).addEventListener('focus', activate);
          row.eq = row.node.querySelector?.('.computer-eq');
          row.eq?.addEventListener('focus', activate);
          row.star?.addEventListener('focus', activate);
          row.folderToggle?.addEventListener('focus', activate);
          row.folderOpen?.addEventListener('focus', activate);
          row.folderYear?.addEventListener('focus', activate);
          row.folderMoves?.forEach(button => button.addEventListener('focus', activate));
        }
        row.node.dataset.index = index;
        if (row.focusNode) row.focusNode.dataset.index = index;
        nodes.set(index, row);
      }
      if (row.node.parentElement !== list || row.node.nextElementSibling !== next) {
        const control = row.node.contains(doc.activeElement) ? doc.activeElement : null;
        list.insertBefore(row.node, next);
        control?.focus({ preventScroll: true });
      }
      next = row.node;
    }
    recycled.clear();
    if (top != null && top !== position()) scrollTo(top);
    lastTop = position();
    if (!nodes.has(active)) active = nearestRow(preferred);
    setTabStops();
    if (focused) {
      focused = false;
      focus(active, focusedStar);
      focusedStar = false;
    }
  }

  function setTabStops() {
    for (const [index, row] of nodes) {
      if (row.focusable === false) continue;
      const tabIndex = index === active ? 0 : -1;
      (row.focusNode || row.node).tabIndex = tabIndex;
      if (row.star) row.star.tabIndex = tabIndex;
      if (row.eq) row.eq.tabIndex = tabIndex;
      if (row.folderToggle) row.folderToggle.tabIndex = tabIndex;
      if (row.folderOpen) row.folderOpen.tabIndex = tabIndex;
      if (row.folderYear) row.folderYear.tabIndex = tabIndex;
      row.folderMoves?.forEach(button => { button.tabIndex = tabIndex; });
      const listsBtn = row.node?.querySelector?.('.computer-row-lists');
      if (listsBtn) listsBtn.tabIndex = tabIndex;
    }
  }

  function measureSize() {
    const width = viewport.clientWidth || 0;
    const across = horizontalStride();
    horizontal = across > 0;
    step = across || (typeof stride === 'function' ? stride() : stride);
    const header = typeof headerHeight === 'function' ? headerHeight() : headerHeight;
    extent = horizontal ? width : Math.max(0, (viewport.clientHeight || 0) - header);
    const cardWidth = typeof columnWidth === 'function' ? columnWidth() : columnWidth;
    columns = cardWidth && !horizontal ? Math.max(1, Math.floor((width + columnGap) / (cardWidth + columnGap))) : 1;
  }

  // What is at the top edge now, by item rather than by pixels: the place set
  // on purpose while the list has not moved since, else the first item of the
  // row at the top edge and how far that row starts above the edge.
  function currentPlace(top) {
    if (!(step > 0) || !count) return null;
    if (placed && top === placed.top) return placed;
    const index = Math.min(count - 1, Math.floor(top / step) * columns);
    return { index, offset: Math.floor(index / columns) * step - top, exact: true };
  }

  function topFor({ index, offset, exact }) {
    const rowTop = Math.floor(index / columns) * step;
    const scrollSize = Math.ceil(count / columns) * step - columnGap;
    return exact
      ? Math.max(0, Math.min(rowTop - offset, Math.max(0, scrollSize - extent)))
      : computerAnchorTop(rowTop, offset, step - columnGap, extent, scrollSize);
  }

  function remember(index, offset, exact = true) {
    placed = position() > 0 && index >= 0 && index < count ? { index, offset, exact, top: position() } : null;
  }

  // Issue #6: a new width can change the column count (a window resize, the
  // Large video switch, the docked rail settling a pixel wider). The same
  // scrollTop then shows rows further down or up the list, so the items that
  // were at the top go back to the top instead.
  function measure() {
    if (!viewport.clientWidth || !viewport.clientHeight) {
      if (!hiddenPlace) {
        const keep = currentPlace(lastTop);
        hiddenPlace = { ...keep, key: nodes.get(keep?.index)?.key, top: lastTop };
      }
      return;
    }
    const before = { columns, step, horizontal };
    const wasHidden = hiddenPlace !== null;
    const keep = hiddenPlace || currentPlace(position());
    hiddenPlace = null;
    measureSize();
    if (keep && (wasHidden || columns !== before.columns || step !== before.step || horizontal !== before.horizontal)) {
      // Lay out the new spacer before the browser clamps the scroll position.
      draw(active, keep.index == null ? Math.min(keep.top, scrollLimit()) : topFor(keep));
      placed = keep.index == null ? null : { ...keep, top: position() };
      return;
    }
    draw();
  }

  function scrolled() {
    if (!viewport.clientHeight || !viewport.clientWidth) return;
    lastTop = position();
    if (frame != null) return;
    if (!requestFrame) {
      if (!hiddenPlace) draw();
      return;
    }
    frame = requestFrame(() => {
      frame = null;
      if (!hiddenPlace) draw();
    });
  }

  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const row = nodes.get(active);
    const rowNode = row?.focusNode || row?.node;
    // Arrow keys still move when focus is on the folder icon or its name.
    if (event.target !== viewport && event.target !== rowNode && event.target !== row?.star && event.target !== row?.eq
      && event.target !== row?.folderToggle && event.target !== row?.folderOpen
      && event.target !== row?.folderYear && !row?.folderMoves?.includes(event.target)) return;
    if (active < 0) return;
    const page = Math.max(1, Math.floor(extent / step)) * columns;
    const moves = {
      PageUp: -page, PageDown: page,
      ...(!horizontal && { ArrowUp: -columns, ArrowDown: columns }),
      ...(columnWidth ? { ArrowLeft: -1, ArrowRight: 1 } : {}),
      Home: -count, End: count,
    };
    const move = moves[event.key];
    if (typeof move !== 'number') return;
    event.preventDefault();
    const direction = Math.sign(move);
    const target = Math.min(count - 1, Math.max(0, active + move));
    // Skip any non-interactive disc heading, including the first row.
    let index = target;
    while (index >= 0 && index < count && !canFocus(index)) index += direction;
    if (index < 0 || index >= count) {
      index = target - direction;
      while (index >= 0 && index < count && !canFocus(index)) index -= direction;
    }
    if (index < 0 || index >= count) return;
    const top = Math.floor(index / columns) * step;
    scrollTo(Math.max(0, Math.min(top, Math.max(position(), top + step - extent))));
    active = index;
    draw();
    setTabStops();
    focus(active, event.target === row?.star);
  }

  const options = { signal: listeners.signal };
  viewport.tabIndex = -1;
  viewport.addEventListener('scroll', scrolled, { ...options, passive: true });
  viewport.addEventListener('keydown', keydown, options);
  const observer = ResizeObserver && new ResizeObserver(measure);
  observer?.observe(viewport);
  if (!observer) win?.addEventListener('resize', measure, options);

  return {
    position,
    captureAnchor(preferredKey) {
      let index = preferredKey != null ? indexOfKey(preferredKey) : -1;
      if (index >= 0 && !nodes.has(index)) index = -1;
      // The top row was picked for its place, not for itself: it comes back
      // at exactly the same offset, even when half of it is above the edge.
      const exact = index < 0;
      if (index < 0) {
        const cur = position();
        let best = -1;
        for (const [idx] of nodes) {
          const rowTop = Math.floor(idx / columns) * step;
          if (rowTop >= cur - step / 2 && (best < 0 || idx < best)) best = idx;
        }
        if (best < 0 && nodes.size) best = Math.min(...nodes.keys());
        index = best;
      }
      if (index < 0 || index >= count) return null;
      const key = nodes.get(index)?.key ?? preferredKey;
      if (key == null) return null;
      const offset = Math.floor(index / columns) * step - position();
      return exact ? { anchorKey: key, anchorOffset: offset, anchorExact: true } : { anchorKey: key, anchorOffset: offset };
    },
    anchorRow(index) {
      const offset = Math.floor(index / columns) * step - position();
      return () => {
        measureSize();
        const rowTop = Math.floor(index / columns) * step;
        const scrollSize = Math.ceil(count / columns) * step - columnGap;
        draw(index, computerAnchorTop(rowTop, offset, step - columnGap, extent, scrollSize));
      };
    },
    focusedRow() {
      const row = nodes.get(active);
      if (row?.node.contains(doc.activeElement)) return { index: active, key: row.key, top: position() };
      return null;
    },
    update(size, top, restoreFocus = null, indexOfRow) {
      if (top === undefined) {
        top = hiddenPlace?.top ?? position();
        if (!restoreFocus && hiddenPlace?.key != null) {
          restoreFocus = { anchorKey: hiddenPlace.key, anchorOffset: hiddenPlace.offset, anchorExact: hiddenPlace.exact };
        }
      }
      const previous = restoreFocus?.index ?? active;
      const row = nodes.get(active);
      const key = restoreFocus?.key ?? (row?.node.contains(doc.activeElement) || indexOfRow ? row?.key : null);
      const matching = key == null ? -1 : indexOfKey(key);
      active = -1;
      const reused = [];
      for (const [index, row] of nodes) {
        const next = indexOfRow?.(row) ?? -1;
        if (next < 0) remove(index, row);
        else {
          row.node.dataset.index = next;
          if (row.focusNode) row.focusNode.dataset.index = next;
          const hadStarFocus = row.star && doc.activeElement === row.star;
          row.reindex?.(next);
          if (hadStarFocus && row.star.hidden) focused = true;
          reused.push([next, row]);
        }
      }
      nodes.clear();
      for (const [index, row] of reused) nodes.set(index, row);
      if (indexOfRow) active = matching < 0 ? previous : matching;
      focused ||= Boolean(restoreFocus?.key != null) || doc.activeElement === viewport;
      count = size;
      rendered = null;
      measureSize();
      const { total } = computerWindow(count, step, extent, 0, columns);
      // Set the scroll position after the new scroll extent exists.
      placeWindow({ start: 0, end: 0, total, columns, horizontal, step });
      let targetTop = top;
      let anchored = null;
      if (restoreFocus?.anchorKey != null && Number.isFinite(restoreFocus.anchorOffset)) {
        const anchorIndex = indexOfKey(restoreFocus.anchorKey);
        if (anchorIndex >= 0) {
          anchored = { index: anchorIndex, offset: restoreFocus.anchorOffset, exact: restoreFocus.anchorExact === true };
          targetTop = topFor(anchored);
        }
        // The anchored row is gone: keep the saved pixels. The next restore
        // that finds a row clamps them, and the browser clamps the rest.
      } else if (restoreFocus == null) {
        const limit = scrollLimit();
        const numeric = Math.max(0, Number(top) || 0);
        // A few pixels past the end are still that list's place (a short
        // list never scrolls, and the saved number has to come back).
        // Anything further, a list that lost whole rows, stops on the last one.
        targetTop = numeric <= limit + 16 ? numeric : limit;
      }
      scrollTo(targetTop);
      hiddenPlace = !viewport.clientWidth || !viewport.clientHeight
        ? { ...anchored, key: anchored && restoreFocus.anchorKey, top } : null;
      if (anchored) remember(anchored.index, anchored.offset, anchored.exact);
      else placed = null;
      draw(matching < 0 ? previous : matching);
    },
    focusKey(key, fallback) {
      const index = indexOfKey(key);
      if (index < 0) return focus(fallback);
      const row = nodes.get(index);
      const start = Math.floor(index / columns) * step;
      const offset = position();
      // Overscan can keep a tile mounted beyond the visible edge.
      const visible = row && start < offset + extent && start + step - columnGap > offset;
      const control = visible ? (row.focusNode || row.node) : viewport;
      control.focus({ preventScroll: true });
    },
    // Puts the row holding `index` at the top and draws it at once, rows
    // not mounted yet included. The offset stops at the end of the list, so
    // the last rows and a list shorter than the viewport cannot scroll past
    // it. Returns the new offset, or null for a sideways strip or a bad index.
    scrollToIndex(index) {
      if (!viewport.clientWidth || !viewport.clientHeight) return null;
      measureSize();
      if (horizontal || !(step > 0) || !Number.isInteger(index) || index < 0 || index >= count) return null;
      const top = Math.floor(index / columns) * step;
      // Stop on the last row the viewport can actually reach. A later restore
      // then saves that stopped place, not a row past the end of the list.
      hiddenPlace = null;
      draw(index, Math.min(top, scrollLimit()));
      remember(index, top - position());
      return position();
    },
    // Brings the row holding `index` into view, centred, unless all of it is
    // already showing (then nothing moves). Returns whether the index exists.
    revealIndex(index, focusRow = false) {
      if (!Number.isInteger(index) || index < 0 || index >= count || !viewport.clientWidth || !viewport.clientHeight) return false;
      measure();
      if (!(step > 0)) return false;
      const size = step - columnGap;
      const rowTop = Math.floor(index / columns) * step;
      const top = position();
      if (rowTop < top || rowTop + size > top + extent) {
        scrollTo(Math.max(0, Math.min(Math.round(rowTop - (extent - size) / 2), scrollLimit())));
        remember(index, rowTop - position());
      }
      draw(index);
      if (focusRow) focus(index);
      return true;
    },
    // The first item of the row at the top edge (a row more than half above
    // the edge counts as gone), or -1.
    topIndex(top = position()) {
      if (horizontal || !(step > 0) || !count) return -1;
      return Math.min(count - 1, Math.floor((Math.max(0, top) + step / 2) / step) * columns);
    },
    forEachRow(fn) { nodes.forEach(fn); },
    focus,
    destroy() {
      listeners.abort();
      viewport.removeEventListener('scroll', scrolled);
      viewport.removeEventListener('keydown', keydown);
      if (!observer) win?.removeEventListener('resize', measure);
      observer?.disconnect();
      if (frame != null) cancelFrame?.(frame);
      for (const [index, row] of nodes) remove(index, row);
      recycled.clear();
    },
  };
}
