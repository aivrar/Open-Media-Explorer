// Manual widths live only as long as this page, keyed by the actual column set.
const manual = new Map();
const minimum = { Track: 52, Title: 138, Artist: 92, Album: 92, Year: 72, Length: 94, Format: 88, Size: 96 };
const weights = { Title: 3, Artist: 2, Album: 2, Genre: 2 };
const fixed = { Grip: 32, Actions: 56, Play: 80, Lists: 132 };
const sum = values => values.reduce((total, value) => total + value, 0);

function fit(columns, natural, minima, available) {
  const cramped = sum(natural) > available;
  const widths = natural.map((width, i) => {
    if (!cramped) return width;
    // One extreme tag should not squeeze every other column to its minimum.
    const limit = weights[columns[i].name] ? Math.max(360, available * 0.6) : 200;
    return Math.max(minima[i], Math.min(width, Math.ceil(limit)));
  });
  let extra = available - sum(widths);
  // Give text fields the surplus. When space is tight, shrink long text
  // first, then technical fields. Below the minima the viewport scrolls.
  const text = columns.map(column => weights[column.name] || 0);
  for (const flexible of [true, false]) {
    const shares = widths.map((width, i) => {
      if (Boolean(text[i]) !== flexible) return 0;
      if (extra < 0) return width - minima[i];
      return text[i];
    });
    const total = sum(shares);
    if (!total) continue;
    const amount = Math.max(-total, extra);
    let used = 0;
    for (let i = 0; i < widths.length; i++) {
      const before = Math.round(amount * used / total);
      used += shares[i];
      widths[i] += Math.round(amount * used / total) - before;
    }
    extra -= amount;
    if (!extra) break;
  }
  return widths;
}

export function mountComputerColumns({ table, viewport, headers, columns, layout, tree, favoritable, sortable, eq, technical }) {
  const doc = table.ownerDocument;
  const win = doc.defaultView;
  const group = doc.createElement('colgroup');
  const star = favoritable ? 34 : 0;
  if (star) {
    const col = doc.createElement('col');
    col.className = 'computer-star-column';
    col.style.width = star + 'px';
    group.append(col);
  }
  const cols = headers.map(th => {
    const col = doc.createElement('col');
    col.dataset.column = th.dataset.column;
    group.append(col);
    return col;
  });
  table.append(group);
  const key = [layout, tree, star, ...columns.map(column => column.name)].join('/');
  const ctx = doc.createElement('canvas').getContext?.('2d');
  const measure = value => {
    const text = String(value ?? '').replace(/[ \t\r\n\f]+/g, ' ').trim();
    return ctx ? Math.ceil(ctx.measureText(text).width) : text.length * 8;
  };
  let widths, natural, minima, drag, lastWidth, needsFit;
  const available = () => Math.max(0, (viewport.clientWidth || 0) - star);
  function finishDrag() {
    if (!drag) return;
    const { handle, id } = drag;
    drag = null;
    if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
    win?.removeEventListener?.('blur', handleBlur);
  }
  function handleBlur() {
    finishDrag();
    refit();
  }
  function paint(next) {
    widths = next;
    table.style.width = (star + sum(widths)) + 'px';
    widths.forEach((width, i) => {
      cols[i].style.width = width + 'px';
      if (tree) table.style.setProperty?.('--width-' + cols[i].dataset.column, width + 'px');
      handles[i]?.setAttribute('aria-valuenow', width);
      handles[i]?.setAttribute('aria-valuemin', minima[i]);
    });
  }
  function resize(i, width) {
    const next = widths.slice();
    next[i] = Math.max(minima[i], Math.min(Math.max(2400, natural[i]), Math.round(width)));
    const saved = manual.get(key) || [];
    saved[i] = next[i];
    manual.set(key, saved);
    paint(next);
  }
  const handles = headers.map((th, i) => {
    const column = columns[i];
    if (fixed[column.name] || column.action) return null;
    const handle = doc.createElement('span');
    handle.className = 'computer-col-resizer';
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize ' + column.name);
    handle.title = 'Drag or use arrow keys to resize. Double-click or press Enter to fit.';
    handle.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (event.button !== 0 || drag || !widths || !handle.setPointerCapture) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      drag = { handle, id: event.pointerId, x: event.clientX, width: widths[i] };
      win?.addEventListener?.('blur', handleBlur);
    });
    handle.addEventListener('pointermove', event => {
      if (drag?.handle !== handle || drag.id !== event.pointerId) return;
      event.stopPropagation();
      resize(i, drag.width + event.clientX - drag.x);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      handle.addEventListener(type, event => {
        event.stopPropagation();
        if (drag?.handle !== handle || drag.id !== event.pointerId) return;
      finishDrag();
      refit();
      });
    }
    handle.addEventListener('click', event => event.stopPropagation());
    handle.addEventListener('dblclick', event => {
      event.stopPropagation();
      resize(i, natural[i]);
    });
    handle.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
          || !['ArrowLeft', 'ArrowRight', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      resize(i, event.key === 'Enter' ? natural[i] : widths[i] + (event.key === 'ArrowLeft' ? -10 : 10));
    });
    th.append(handle);
    return handle;
  });
  function refit(force = false) {
    if (!natural) return;
    if (drag) {
      needsFit ||= force;
      return;
    }
    force ||= needsFit;
    needsFit = false;
    const room = available();
    if (!force && room === lastWidth) return;
    lastWidth = room;
    const saved = manual.get(key) || [];
    const automatic = [];
    const next = columns.map((column, i) => {
      if (saved[i] != null) return Math.max(minima[i], Math.min(saved[i], Math.max(2400, natural[i])));
      automatic.push(i);
      return 0;
    });
    const fitted = fit(automatic.map(i => columns[i]), automatic.map(i => natural[i]),
      automatic.map(i => minima[i]), room - sum(next));
    automatic.forEach((i, index) => { next[i] = fitted[index]; });
    paint(next);
  }
  const observer = win?.ResizeObserver && new win.ResizeObserver(() => refit());
  observer?.observe(viewport);
  return {
    destroy() { finishDrag(); observer?.disconnect(); },
    update(count, rowAt) {
      const font = win?.getComputedStyle?.(table);
      if (ctx && font) ctx.font = '600 ' + font.fontSize + ' ' + font.fontFamily;
      minima = columns.map(({ name }) => fixed[name] || minimum[name] || 80);
      natural = columns.map(({ name, heading }, i) => fixed[name] ||
        Math.max(minima[i], measure(heading ?? name) + (sortable ? 44 : 28)));
      if (ctx && font) ctx.font = font.fontSize + ' ' + font.fontFamily;
      const details = technical?.();
      const measured = new Map();
      for (let r = 0; r < count; r++) {
        const { entry, depth } = rowAt(r) || {};
        if (!entry) continue;
        columns.forEach((column, i) => {
          if (fixed[column.name] || column.action || column.render) return;
          const value = column.text ? column.text(entry, details) : column.key(entry);
          const label = String(value ?? column.empty ?? '\u2014') || column.empty || '\u2014';
          let padding = 26;
          if (column.name === 'Title' || column.name === 'Genre') {
            if (eq) padding += 34;
            if (tree) padding += Math.min(96, (depth || 0) * 32);
            if (column.name === 'Title' && entry.kind === 'video' && !entry.ephemeral) padding += eq ? 139 : 136;
            if (entry.missing) padding += 96;
            else if (entry.error) padding += 27;
            minima[i] = Math.max(minima[i], padding + 56);
          }
          if (!measured.has(label)) measured.set(label, measure(label));
          natural[i] = Math.max(natural[i], measured.get(label) + padding);
        });
      }
      natural = natural.map((width, i) => Math.max(width, minima[i]));
      handles.forEach((handle, i) => handle?.setAttribute('aria-valuemax', Math.max(2400, natural[i])));
      refit(true);
    },
  };
}
