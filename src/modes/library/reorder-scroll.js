const EDGE_ZONE = 64;
const MIN_SPEED = 4;
const MAX_SPEED = 22;
const DRAG_EVENT_TIMEOUT = 1_000;

export function reorderScrollSpeed(y, top, bottom) {
  const zone = Math.min(EDGE_ZONE, (bottom - top) / 2);
  if (zone <= 0) return 0;
  const above = y - top;
  const below = bottom - y;
  const distance = Math.min(above, below);
  if (distance > zone || above === below) return 0;
  const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * (1 - Math.max(0, distance) / zone);
  return above < below ? -Math.round(speed) : Math.round(speed);
}

function measureScrollArea(scroller, doc) {
  const pane = scroller.getBoundingClientRect();
  const covers = ['player-bar', 'video-el'].map((id) => doc.getElementById(id)?.getBoundingClientRect());
  const top = Math.max(0, pane.top);
  const viewportBottom = Math.min(pane.bottom, doc.defaultView.innerHeight);
  return ({ x, y }) => {
    if (x < pane.left || x >= pane.right) return 0;
    let bottom = viewportBottom;
    for (const cover of covers) {
      if (cover?.height > 0 && cover.bottom > top && x >= cover.left && x < cover.right) {
        bottom = Math.min(bottom, cover.top);
      }
    }
    return reorderScrollSpeed(y, top, bottom);
  };
}

// These listeners belong to one native reorder drag. A stationary pointer
// can keep scrolling between dragover events and is hit-tested after a scroll.
export function startReorderScroll(scroller, { refresh, leave, end, canExtend, extend }) {
  const doc = scroller?.ownerDocument;
  const win = doc?.defaultView;
  if (!win?.requestAnimationFrame) return null;
  let point = null;
  let lastDragEvent = 0;
  const now = () => (win.performance || performance).now();
  let frame = null;
  let stopped = false;
  let speedAt = measureScrollArea(scroller, doc);
  let lastScrollTop = scroller.scrollTop;

  function hasRoom(speed) {
    return speed < 0
      ? scroller.scrollTop > 0
      : scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1;
  }

  function queue() {
    const speed = point && speedAt(point);
    if (!stopped && speed && (hasRoom(speed) || canExtend(speed))) {
      if (frame === null) frame = win.requestAnimationFrame(tick);
    } else if (frame !== null) {
      win.cancelAnimationFrame(frame);
      frame = null;
    }
  }

  function refreshAtPointer() {
    if (point) refresh(point, doc.elementFromPoint(point.x, point.y));
  }

  function tick() {
    frame = null;
    if (stopped || !point) return;
    if (now() - lastDragEvent > DRAG_EVENT_TIMEOUT) {
      suspend();
      return;
    }
    speedAt = measureScrollArea(scroller, doc);
    const speed = speedAt(point);
    if (!speed) return;
    if (!hasRoom(speed) && canExtend(speed)) extend(speed);
    scroller.scrollTop += speed;
    lastScrollTop = scroller.scrollTop;
    refreshAtPointer();
    queue();
  }

  function suspend() {
    point = null;
    leave();
    queue();
  }

  function onDragOver(event) {
    const { clientX: x, clientY: y } = event;
    if (x < 0 || y < 0 || x >= win.innerWidth || y >= win.innerHeight) {
      suspend();
      return;
    }
    lastDragEvent = now();
    point = { x, y };
    if (!scroller.contains(event.target)) leave();
    queue();
  }

  function onScroll() {
    const scrollTop = scroller.scrollTop;
    if (scrollTop === lastScrollTop) return;
    lastScrollTop = scrollTop;
    refreshAtPointer();
    queue();
  }

  function onResize() {
    speedAt = measureScrollArea(scroller, doc);
    refreshAtPointer();
    queue();
  }

  function onDragLeave(event) {
    if (event.relatedTarget) return;
    const { clientX: x, clientY: y, target } = event;
    if (target === doc.documentElement || x <= 0 || y <= 0 || x >= win.innerWidth || y >= win.innerHeight) suspend();
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') end();
  }

  function onDrop(event) {
    // The results pane handles and ends its own drops.
    if (!scroller.contains(event.target)) end();
  }

  doc.addEventListener('dragover', onDragOver, true);
  doc.addEventListener('dragenter', onDragOver, true);
  doc.addEventListener('dragleave', onDragLeave, true);
  doc.addEventListener('drop', onDrop, true);
  doc.addEventListener('dragend', end, true);
  doc.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('blur', suspend);
  win.addEventListener('resize', onResize);
  scroller.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    stopped = true;
    point = null;
    queue();
    doc.removeEventListener('dragover', onDragOver, true);
    doc.removeEventListener('dragenter', onDragOver, true);
    doc.removeEventListener('dragleave', onDragLeave, true);
    doc.removeEventListener('drop', onDrop, true);
    doc.removeEventListener('dragend', end, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('blur', suspend);
    win.removeEventListener('resize', onResize);
    scroller.removeEventListener('scroll', onScroll);
  };
}
