export function computerWindow(count, stride, height, scrollTop, columns = 1) {
  const total = Math.ceil(count / columns) * stride;
  if (height <= 0 || count === 0) return { start: 0, end: 0, total };
  const top = Math.max(0, Math.min(scrollTop, total - height));
  const start = Math.max(0, Math.floor(top / stride) - 1) * columns;
  const end = Math.min(count, (Math.ceil((top + height) / stride) + 1) * columns);
  return { start, end, total };
}

export function mountComputerWindow(viewport, list, {
  stride, columnWidth, columnGap = 0, headerHeight = 0,
  makeRow, indexOfKey, placeWindow, endMarker = null, canFocus = () => true,
  doc = viewport.ownerDocument, win = doc.defaultView,
  requestFrame = win?.requestAnimationFrame?.bind(win),
  cancelFrame = win?.cancelAnimationFrame?.bind(win),
  ResizeObserver = win?.ResizeObserver,
}) {
  const nodes = new Map();
  const listeners = new AbortController();
  let count = 0;
  let columns = 1;
  let height = 0;
  let active = -1;
  let frame = null;
  let focused = false;
  let rendered;

  function remove(index, row) {
    if (doc.activeElement === row.node) focused = true;
    row.dispose?.();
    row.node.remove();
    nodes.delete(index);
  }

  function nearestRow(index) {
    const total = rendered?.total || 0;
    const top = Math.max(0, Math.min(viewport.scrollTop || 0, total - height));
    const start = Math.floor(top / stride) * columns;
    const end = Math.ceil((top + height) / stride) * columns;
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

  function focus(index) {
    const target = nodes.get(nearestRow(index));
    (target?.node || viewport).focus({ preventScroll: true });
  }

  function draw(preferred = active) {
    const { start, end, total } = computerWindow(count, stride, height, viewport.scrollTop || 0, columns);
    if (rendered && rendered.start === start && rendered.end === end
      && rendered.total === total && rendered.columns === columns) return;
    rendered = { start, end, total, columns };
    for (const [index, row] of nodes) {
      if (index < start || index >= end) remove(index, row);
    }
    placeWindow({ start, end, total, columns });
    let next = endMarker;
    for (let index = end - 1; index >= start; index--) {
      let row = nodes.get(index);
      if (!row) {
        row = makeRow(index);
        if (row.focusable !== false) {
          row.node.dataset.index = index;
          row.node.addEventListener('focus', () => {
            active = index;
            setTabStops();
          });
        }
        nodes.set(index, row);
        list.insertBefore(row.node, next);
      }
      next = row.node;
    }
    if (!nodes.has(active)) active = nearestRow(preferred);
    setTabStops();
    if (focused) {
      focused = false;
      focus(active);
    }
  }

  function setTabStops() {
    for (const [index, row] of nodes) {
      if (row.focusable !== false) row.node.tabIndex = index === active ? 0 : -1;
    }
  }

  function measureSize() {
    const width = viewport.clientWidth || 0;
    height = Math.max(0, (viewport.clientHeight || 0) - headerHeight);
    columns = columnWidth ? Math.max(1, Math.floor((width + columnGap) / (columnWidth + columnGap))) : 1;
  }

  function measure() {
    measureSize();
    draw();
  }

  function scrolled() {
    if (frame != null) return;
    if (!requestFrame) {
      draw();
      return;
    }
    frame = requestFrame(() => {
      frame = null;
      draw();
    });
  }

  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target !== viewport && event.target?.dataset?.index === undefined) return;
    if (active < 0) return;
    const page = Math.max(1, Math.floor(height / stride)) * columns;
    const moves = {
      ArrowUp: -columns, ArrowDown: columns, PageUp: -page, PageDown: page,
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
    const top = Math.floor(index / columns) * stride;
    viewport.scrollTop = Math.max(0, Math.min(top, Math.max(viewport.scrollTop, top + stride - height)));
    active = index;
    draw();
    setTabStops();
    focus(active);
  }

  const options = { signal: listeners.signal };
  viewport.tabIndex = -1;
  viewport.addEventListener('scroll', scrolled, { ...options, passive: true });
  viewport.addEventListener('keydown', keydown, options);
  const observer = ResizeObserver && new ResizeObserver(measure);
  observer?.observe(viewport);
  if (!observer) win?.addEventListener('resize', measure, options);

  return {
    focusedRow() {
      const row = nodes.get(active);
      if (row && row.node === doc.activeElement) return { index: active, key: row.key, top: viewport.scrollTop };
      return null;
    },
    update(size, top = viewport.scrollTop || 0, restoreFocus = null) {
      const previous = restoreFocus?.index ?? active;
      const key = restoreFocus?.key ?? nodes.get(active)?.key;
      const matching = key == null ? -1 : indexOfKey(key);
      active = -1;
      for (const [index, row] of nodes) remove(index, row);
      focused ||= Boolean(restoreFocus) || doc.activeElement === viewport;
      count = size;
      rendered = null;
      measureSize();
      const { total } = computerWindow(count, stride, height, 0, columns);
      // Set the scroll position after the new scroll extent exists.
      placeWindow({ start: 0, end: 0, total, columns });
      viewport.scrollTop = top;
      draw(matching < 0 ? previous : matching);
    },
    forEachRow(fn) { nodes.forEach(fn); },
    focus,
    destroy() {
      listeners.abort();
      observer?.disconnect();
      if (frame != null) cancelFrame?.(frame);
      for (const [index, row] of nodes) remove(index, row);
    },
  };
}
