// Manual widths live only as long as this page, keyed by layout and column name.
const manual = new Map();
const minimum = {
  Track: 52, Title: 138, Artist: 92, Album: 92, Year: 72, Length: 94, Format: 88, Size: 96,
  Quality: 104, Episode: 92, Chapter: 92, Start: 80,
};
const weights = { Title: 3, Artist: 2, Album: 2, Genre: 2 };
const fixed = { Grip: 32, Actions: 56, Play: 80, Lists: 132 };
const sum = values => values.reduce((total, value) => total + value, 0);

// Cumulative rounding allocates every pixel even at odd viewport widths.
function distribute(widths, shares, total, amount) {
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const before = Math.round(amount * used / total);
    used += shares[i];
    widths[i] += Math.round(amount * used / total) - before;
  }
}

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
    distribute(widths, shares, total, amount);
    extra -= amount;
    if (!extra) break;
  }
  return widths;
}

export function mountComputerColumns({ table, viewport, headers, columns, layout, tree, favoritable, sortable, eq, technical, picker, onWidth }) {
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
  if (table.children.length) table.insertBefore(group, table.children[0]);
  else table.append(group);
  const key = [layout, tree, star, picker || ''].join('/');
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
  // Keep the dragged field under the pointer unless it is the only option.
  function fill(next, held) {
    const extra = available() - sum(next);
    if (extra <= 0) return;
    const saved = manual.get(key);
    const flexible = columns.map((column, i) =>
      fixed[column.name] || column.action ? 0 : weights[column.name] || 1);
    for (const shares of [
      flexible.map((weight, i) => i !== held && !saved?.has(columns[i].name) && weights[columns[i].name] ? weight : 0),
      flexible.map((weight, i) => i !== held && !saved?.has(columns[i].name) ? weight : 0),
      flexible.map((weight, i) => i !== held ? weight : 0),
      flexible,
    ]) {
      const total = sum(shares);
      if (!total) continue;
      distribute(next, shares, total, extra);
      break;
    }
  }
  function paint(next, held) {
    fill(next, held);
    widths = next;
    table.style.width = (star + sum(widths)) + 'px';
    onWidth?.(star + sum(widths));
    widths.forEach((width, i) => {
      cols[i].style.width = width + 'px';
      if (tree) table.style.setProperty?.('--width-' + cols[i].dataset.column, width + 'px');
      handles[i]?.setAttribute('aria-valuenow', width);
      handles[i]?.setAttribute('aria-valuemin', minima[i]);
    });
  }
  function resize(i, width) {
    const next = (drag?.original || widths).slice();
    next[i] = Math.max(minima[i], Math.min(Math.max(2400, natural[i]), Math.round(width)));
    const saved = manual.get(key) || new Map();
    saved.set(columns[i].name, next[i]);
    manual.set(key, saved);
    paint(next, i);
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
      drag = { handle, id: event.pointerId, x: event.clientX, width: widths[i], original: widths };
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
    const saved = manual.get(key);
    const automatic = [];
    const next = columns.map((column, i) => {
      const width = saved?.get(column.name);
      if (width != null) return Math.max(minima[i], Math.min(width, Math.max(2400, natural[i])));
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
    destroy() { finishDrag(); observer?.disconnect(); group.remove(); },
    reset() {
      manual.delete(key);
      refit(true);
    },
    update(count, rowAt) {
      const font = win?.getComputedStyle?.(table);
      if (ctx && font) ctx.font = '600 ' + font.fontSize + ' ' + font.fontFamily;
      minima = columns.map(({ name }) => fixed[name] || minimum[name] || 80);
      natural = columns.map(({ name, heading }, i) => fixed[name] ||
        Math.max(minima[i], measure(heading ?? name) + (sortable ? 44 : 28)));
      if (picker) {
        const last = columns.length - 1;
        minima[last] += 36;
        natural[last] += 36;
      }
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

// Keep the native horizontal gesture and let vertical scrolling chain at edges.
export function computerTableWheel(viewport, header) {
  let listening = false;
  function wheel(event) {
    if (event.defaultPrevented || event.ctrlKey || event.deltaX || !event.deltaY) return;
    const limit = viewport.scrollWidth - viewport.clientWidth;
    if (limit <= 0) return;
    if (!event.shiftKey && !header.contains(event.target) && event.target?.tagName !== 'THEAD'
        && viewport.scrollHeight > viewport.clientHeight + 1) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    const next = Math.min(limit, Math.max(0, viewport.scrollLeft + event.deltaY * unit));
    if (next === viewport.scrollLeft) return;
    event.preventDefault();
    viewport.scrollLeft = next;
  }
  return width => {
    const overflow = width > viewport.clientWidth;
    if (listening === overflow) return;
    listening = overflow;
    if (overflow) viewport.addEventListener('wheel', wheel, { passive: false });
    else viewport.removeEventListener('wheel', wheel);
  };
}

export function mountColumnPicker(header, thead, columns, defaults, change, resetWidths) {
  const doc = header.ownerDocument;
  const button = doc.createElement('button');
  button.className = 'computer-columns-button';
  button.type = 'button';
  button.title = 'Columns';
  button.setAttribute('aria-label', 'Columns');
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  let dialog, listeners;
  function close(restore = true) {
    if (!dialog) return;
    listeners.abort();
    const scroll = button.closest?.('.computer-viewport');
    const left = scroll?.scrollLeft;
    dialog.close?.();
    dialog.remove();
    dialog = null;
    button.setAttribute('aria-expanded', 'false');
    if (restore) button.focus?.({ preventScroll: true });
    if (scroll) scroll.scrollLeft = left;
  }
  function escape(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  function outside(event) {
    if (!dialog.contains(event.target)) return close();
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right
        || event.clientY < box.top || event.clientY > box.bottom) close();
  }
  function open(event) {
    event.preventDefault();
    event.stopPropagation();
    if (dialog) return close();
    const pointer = event.type === 'contextmenu' && (event.clientX || event.clientY);
    const anchor = (event.type === 'contextmenu' ? event.target : button).getBoundingClientRect?.();
    dialog = doc.createElement('dialog');
    dialog.className = 'computer-columns-picker';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Columns');
    const title = doc.createElement('strong');
    title.textContent = 'Columns';
    dialog.append(title);
    const checks = new Map();
    for (const column of columns) {
      if (fixed[column.name] || column.action) continue;
      const label = doc.createElement('label');
      const check = doc.createElement('input');
      check.type = 'checkbox';
      check.checked = visible.includes(column);
      check.disabled = column.name === 'Title';
      check.setAttribute('aria-label', column.name);
      const caption = doc.createElement('span');
      caption.textContent = column.name === 'Track' ? '# / Track' : column.name;
      label.append(check, caption);
      dialog.append(label);
      checks.set(column, check);
      check.addEventListener('change', () => {
        visible = columns.filter(item => !checks.has(item) || checks.get(item).checked || item.name === 'Title');
        change(visible);
      });
    }
    function action(text, run) {
      const node = doc.createElement('button');
      node.className = 'btn';
      node.type = 'button';
      node.textContent = text;
      node.addEventListener('click', run);
      dialog.append(node);
    }
    action('Reset column widths', resetWidths);
    action('Reset defaults', () => {
      visible = defaults;
      for (const [column, check] of checks) check.checked = visible.includes(column);
      resetWidths();
      change(visible, true);
    });
    action('Done', () => close());
    doc.body.append(dialog);
    button.setAttribute('aria-expanded', 'true');
    dialog.showModal?.();
    const win = doc.defaultView;
    function position() {
      if (!win) return;
      const x = pointer ? event.clientX : (anchor?.right ?? win.innerWidth) - dialog.offsetWidth;
      const y = pointer ? event.clientY : (anchor?.bottom ?? 4);
      dialog.style.left = Math.max(4, Math.min(x, win.innerWidth - dialog.offsetWidth - 4)) + 'px';
      dialog.style.top = Math.max(4, Math.min(y, win.innerHeight - dialog.offsetHeight - 4)) + 'px';
    }
    position();
    listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    doc.addEventListener('pointerdown', outside, options);
    doc.addEventListener('keydown', escape, options);
    win?.addEventListener('resize', position, options);
    dialog.querySelector?.('input:enabled')?.focus({ preventScroll: true });
  }
  let visible;
  button.addEventListener('click', open);
  header.addEventListener('contextmenu', open);
  thead.addEventListener('contextmenu', open);
  return {
    attach(th, selected) {
      visible = selected;
      th.classList.add('has-column-picker');
      th.append(button);
    },
    destroy() {
      close(false);
      button.removeEventListener('click', open);
      header.removeEventListener('contextmenu', open);
      thead.removeEventListener('contextmenu', open);
    },
  };
}
