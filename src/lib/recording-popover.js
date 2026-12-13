import { jobStatus } from './capture-view.js';
import { syncMpvSurface } from './mpv-playback.js';

/** Keep rows keyed by job so polling never replaces a focused Stop button. */
export function mountRecordingPopover(app, control) {
  const tools = document.querySelector?.('.topbar-tools');
  if (!tools) return null;
  const host = window;

  function add(parent, tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    parent.appendChild(node);
    return node;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn recording-count';
  button.hidden = true;
  tools.prepend(button);
  const panel = add(app, 'section', 'recording-popover');
  panel.popover = 'auto';
  panel.id = 'recordings-panel';
  panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'recordings-heading');
  button.setAttribute('aria-haspopup', 'dialog');
  button.popoverTargetElement = panel;
  const heading = add(panel, 'h2', 'recording-heading');
  heading.id = 'recordings-heading';
  heading.textContent = 'Active recordings';
  const announcement = add(panel, 'div', 'sr-only');
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-atomic', 'true');
  const rows = new Map();
  let trigger = null;
  let returnFocus = null;
  let destroyed = false;

  const isOpen = () => panel.matches?.(':popover-open') ?? panel.open === true;

  function position() {
    const anchor = trigger?.getBoundingClientRect?.();
    if (!anchor) return;
    const gutter = 8;
    const width = Math.min(360, host.innerWidth - 2 * gutter);
    const left = Math.max(gutter, Math.min(anchor.left, host.innerWidth - width - gutter));
    const above = anchor.top > host.innerHeight / 2;
    const top = above ? gutter : Math.max(gutter, anchor.bottom + gutter);
    const bottom = above ? Math.max(gutter, host.innerHeight - anchor.top + gutter) : gutter;
    panel.style.left = `${left}px`;
    panel.style.top = above ? 'auto' : `${top}px`;
    panel.style.bottom = above ? `${bottom}px` : 'auto';
    panel.style.maxHeight = `${Math.max(0, host.innerHeight - top - bottom)}px`;
  }

  function onResize() {
    if (!isOpen()) return;
    position();
    void syncMpvSurface({ immediate: true });
  }

  function focusAction() {
    const entries = [...rows.values()];
    const next = entries.find(({ action }) => !action.hidden && action.getAttribute('aria-disabled') !== 'true')
      || entries.find(({ action }) => !action.hidden);
    (next?.action || panel).focus?.();
  }

  panel.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') {
      trigger ||= event.source || button;
      returnFocus = null;
      position();
      host.addEventListener?.('resize', onResize, true);
      // Measure synchronously after the native top layer has been updated.
      queueMicrotask(() => {
        if (!destroyed && isOpen()) {
          void syncMpvSurface({ immediate: true });
        }
      });
    } else {
      if (panel.contains(document.activeElement)) returnFocus = trigger;
      trigger = null;
      host.removeEventListener?.('resize', onResize, true);
      queueMicrotask(() => {
        if (destroyed || isOpen()) return;
        void syncMpvSurface({ immediate: true });
      });
    }
  });
  panel.addEventListener('toggle', () => {
    if (destroyed) return;
    if (isOpen()) {
      if (!panel.contains(document.activeElement) || document.activeElement === panel) focusAction();
      return;
    }
    if (!returnFocus) return;
    const opener = returnFocus;
    returnFocus = null;
    if (document.activeElement === document.body || panel.contains(document.activeElement)) {
      const fallback = document.getElementById('settings-btn');
      (opener.getClientRects().length && !opener.disabled ? opener : fallback)?.focus();
    }
  });

  function makeRow(id) {
    const row = add(panel, 'div', 'recording-row');
    const details = add(row, 'div', 'recording-details');
    const title = add(details, 'strong', 'recording-title');
    const status = add(details, 'span', 'recording-state');
    const action = add(row, 'button', 'btn');
    action.type = 'button';
    action.addEventListener('click', () => {
      if (!action.hidden && action.getAttribute('aria-disabled') !== 'true') control(id);
    });
    return { row, title, status, action, state: '', error: '' };
  }

  return {
    show(source) {
      if (!rows.size || isOpen()) return;
      trigger = source;
      source?.focus?.({ preventScroll: true });
      panel.showPopover({ source });
    },
    update(jobs, pending, errors) {
      const open = isOpen();
      const focusedAction = open ? document.activeElement : null;
      if (!jobs.length && open) panel.hidePopover();
      button.hidden = !jobs.length;
      const label = jobs.length === 1 ? '1 active recording' : jobs.length + ' active recordings';
      if (button.textContent !== String(jobs.length)) {
        button.title = label + '. Show recordings';
        button.setAttribute('aria-label', button.title);
        button.textContent = String(jobs.length);
      }
      let focusLost = false;
      for (const [id, entry] of rows) {
        if (!jobs.some((job) => job.id === id)) {
          if (entry.action === focusedAction) focusLost = true;
          entry.row.remove();
          rows.delete(id);
        }
      }
      const changes = [];
      for (const job of jobs) {
        if (!rows.has(job.id)) rows.set(job.id, makeRow(job.id));
        const entry = rows.get(job.id);
        const { title, status, action } = entry;
        const view = jobStatus(job, job.item_id);
        if (title.textContent !== job.title) {
          title.textContent = job.title;
          title.title = job.title;
        }
        const error = errors.get(job.id) || '';
        const notice = error || view.notice;
        if (status.textContent !== notice) status.textContent = notice;
        if (entry.error !== error || entry.state !== job.state) {
          if (open) changes.push(`${job.title}. ${error || notice.split(' \u2022 ')[0]}`);
          entry.error = error;
          entry.state = job.state;
        }
        action.hidden = !view.action && !view.secondaryAction;
        if (action.hidden && action === focusedAction) focusLost = true;
        const inactive = String(pending.has(job.id));
        if (action.getAttribute('aria-disabled') !== inactive) action.setAttribute('aria-disabled', inactive);
        const verb = view.action === 'stop' ? 'Stop' : 'Cancel';
        if (action.textContent !== verb) action.textContent = verb;
        const name = verb + ' recording of ' + job.title;
        if (action.getAttribute('aria-label') !== name) action.setAttribute('aria-label', name);
      }
      if (changes.length) announcement.textContent = changes.join(' ');
      if (focusLost && jobs.length) focusAction();
    },
    destroy() {
      destroyed = true;
      host.removeEventListener?.('resize', onResize, true);
      panel.remove();
      button.remove();
      void syncMpvSurface({ immediate: true });
    },
  };
}
