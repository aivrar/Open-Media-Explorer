import { element, button } from './computer-groups.js';

let activeFolderRename = null;

export function closeFolderRename({ restoreFocus = false } = {}) {
  const current = activeFolderRename;
  if (!current) return;
  activeFolderRename = null;
  current.cleanup();
  current.panel.remove();
  if (restoreFocus) current.anchor?.focus?.();
}

export function openFolderRenamePopover(doc, anchor, folder, onRename, page) {
  closeFolderRename();
  if (!doc?.body || !folder?.key || typeof onRename !== 'function') return;
  const panel = element(doc, 'div', 'computer-rename-popover');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', `Rename ${folder.title}`);
  const heading = element(doc, 'div', 'computer-rename-title', 'Folder display name');
  const note = element(doc, 'div', 'computer-rename-note', 'Changes the label in World Media only; folder on disk is not renamed.');
  const form = element(doc, 'form', 'computer-rename-form');
  const input = element(doc, 'input', 'computer-rename-input');
  input.type = 'text';
  input.maxLength = 120;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = folder.customTitle || folder.title || '';
  input.placeholder = folder.defaultTitle || folder.title || 'Folder name';
  input.setAttribute('aria-label', 'Folder display name');
  const actions = element(doc, 'div', 'computer-rename-actions');
  const save = element(doc, 'button', 'btn btn-primary', 'Save');
  save.type = 'submit';
  const cancel = element(doc, 'button', 'btn', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => closeFolderRename({ restoreFocus: true }));
  actions.append(save);
  if (folder.customTitle) {
    const reset = element(doc, 'button', 'btn', 'Reset');
    reset.type = 'button';
    reset.title = `Restore "${folder.defaultTitle || folder.title}"`;
    reset.addEventListener('click', () => {
      onRename(folder.key, '');
      closeFolderRename({ restoreFocus: true });
    });
    actions.append(reset);
  }
  actions.append(cancel);
  form.append(input, actions);
  panel.append(heading, note, form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = input.value.trim();
    const fallback = (folder.defaultTitle || '').trim();
    onRename(folder.key, next === fallback ? '' : next);
    closeFolderRename({ restoreFocus: true });
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeFolderRename({ restoreFocus: true });
  });
  panel.addEventListener('click', (event) => event.stopPropagation());
  doc.body.append(panel);

  const win = doc.defaultView || globalThis;
  function reposition(rect = anchor.getBoundingClientRect?.()) {
    if (!rect || !panel.style) return;
    const vw = Number(win?.innerWidth) || doc.documentElement?.clientWidth || 1024;
    const vh = Number(win?.innerHeight) || doc.documentElement?.clientHeight || 768;
    const w = panel.offsetWidth || 280;
    const h = panel.offsetHeight || 136;
    const margin = 8;
    const left = Math.max(margin, Math.min(rect.right - w, vw - w - margin));
    let top = rect.bottom + 6;
    if (top + h > vh - margin) {
      const above = rect.top - h - 6;
      top = above >= margin ? above : Math.max(margin, vh - h - margin);
    }
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  }

  reposition();
  const onPointerDown = (event) => {
    const target = event.target;
    if (panel.contains?.(target) || anchor?.contains?.(target)) return;
    closeFolderRename();
  };
  doc.addEventListener?.('pointerdown', onPointerDown, { capture: true });
  const viewport = anchor.closest?.('.computer-viewport, .computer-folder-strip');
  let scrollFrame = null;
  function syncAfterScroll() {
    scrollFrame = null;
    if (!anchor.isConnected || !viewport.contains(anchor)) return closeFolderRename();
    const bounds = viewport.getBoundingClientRect?.();
    const rect = anchor.getBoundingClientRect?.();
    if (bounds && rect && (rect.bottom <= bounds.top || rect.top >= bounds.bottom
      || rect.right <= bounds.left || rect.left >= bounds.right)) return closeFolderRename();
    reposition(rect);
  }
  function onScroll() {
    if (!anchor.isConnected) return closeFolderRename();
    // The virtual grid removes offscreen cards in its own animation frame first.
    if (!win.requestAnimationFrame) return syncAfterScroll();
    if (scrollFrame == null) scrollFrame = win.requestAnimationFrame(syncAfterScroll);
  }
  viewport?.addEventListener('scroll', onScroll, { passive: true });
  activeFolderRename = {
    panel, anchor, key: folder.key, page, reposition,
    cleanup() {
      doc.removeEventListener?.('pointerdown', onPointerDown, { capture: true });
      viewport?.removeEventListener('scroll', onScroll);
      if (scrollFrame != null) win.cancelAnimationFrame(scrollFrame);
    },
  };
  input.focus?.({ preventScroll: true });
  input.select?.();
}

export function closeFolderRenameFor(anchor) {
  if (anchor && activeFolderRename?.anchor === anchor) closeFolderRename();
}

export function syncFolderRename(page, headerRename, currentFolder, visible) {
  if (activeFolderRename?.page !== page) return;
  const { anchor, key } = activeFolderRename;
  const present = anchor === headerRename
    ? currentFolder?.key === key : visible.some(directory => directory.key === key);
  if (!present || !anchor.isConnected || !page.contains(anchor)) return closeFolderRename();
  for (let node = anchor; node; node = node.parentElement) {
    if (node.hidden) return closeFolderRename();
    if (node === page) break;
  }
  activeFolderRename.reposition();
}
