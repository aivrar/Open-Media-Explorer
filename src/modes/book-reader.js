/**
 * Companion Maps & Artwork reader for audiobooks.
 * Shows auto-discovered images and CBZ/CBR archives from the book's folder
 * (including "Artwork & Maps" subfolders) plus user-added drag-and-drop files,
 * while audiobook playback continues underneath.
 */

import {
  addComputerBookExtra,
  fetchComputerBookExtraBlob,
  listComputerBookExtras,
  removeComputerBookExtra,
} from '../lib/computer-client.js';
import { mediaFiles } from '../lib/computer-dropped-files.js';
import { pickPlaylistFile } from '../lib/playlist-drop.js';

const ACCEPT_EXTS = '.jpg,.jpeg,.png,.webp,.gif,.cbz,.cbr';
const ALLOWED_EXT_RE = /\.(?:jpe?g|png|webp|gif|cbz|cbr)$/iu;
const MAX_CLIENT_BYTES = 40 * 1024 * 1024;
const ZOOM_STEPS = [0, 1, 1.5, 2]; // 0 = fit

let activeReader = null;

function el(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function closeBookReader({ restoreFocus = false } = {}) {
  const current = activeReader;
  if (!current) return;
  activeReader = null;
  current.destroy(restoreFocus);
}

export function isBookReaderOpen() {
  return Boolean(activeReader);
}

export function openBookReader({
  doc = globalThis.document,
  bookKey = '',
  entryId = '',
  bookTitle = 'Audiobook',
  opener = null,
  onCountChange = null,
  api = {
    list: listComputerBookExtras,
    add: addComputerBookExtra,
    remove: removeComputerBookExtra,
    fetchBlob: fetchComputerBookExtraBlob,
  },
} = {}) {
  closeBookReader();
  if (!doc?.body) return null;

  let destroyed = false;
  let items = [];
  let itemIndex = 0;
  let pageIndex = 0;
  let zoomIndex = 0;
  let pageAbort = null;
  let listAbort = null;
  let dragDepth = 0;
  let panState = null;
  const blobUrls = new Map();

  function revokeAllBlobs() {
    for (const url of blobUrls.values()) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    blobUrls.clear();
  }

  function cacheBlobUrl(key, blob) {
    if (blobUrls.has(key)) return blobUrls.get(key);
    const url = URL.createObjectURL(blob);
    blobUrls.set(key, url);
    if (blobUrls.size > 28) {
      const oldest = blobUrls.keys().next().value;
      if (oldest && oldest !== key) {
        try { URL.revokeObjectURL(blobUrls.get(oldest)); } catch {}
        blobUrls.delete(oldest);
      }
    }
    return url;
  }

  const backdrop = el(doc, 'div', 'book-reader-backdrop');
  const dialog = el(doc, 'div', 'book-reader');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', `${bookTitle} - Media`);
  backdrop.append(dialog);

  // Header
  const header = el(doc, 'div', 'book-reader-header');
  const titleWrap = el(doc, 'div', 'book-reader-title-wrap');
  const titleEl = el(doc, 'h2', 'book-reader-title', `${bookTitle} - Media`);
  const itemSelect = el(doc, 'select', 'book-reader-select');
  itemSelect.setAttribute('aria-label', 'Choose companion artwork or archive');
  itemSelect.hidden = true;
  titleWrap.append(titleEl, itemSelect);

  const controls = el(doc, 'div', 'book-reader-controls');
  const prevBtn = el(doc, 'button', 'btn', 'Prev');
  prevBtn.type = 'button';
  prevBtn.setAttribute('aria-label', 'Previous page');
  const pageInfo = el(doc, 'span', 'book-reader-page-info');
  const nextBtn = el(doc, 'button', 'btn', 'Next');
  nextBtn.type = 'button';
  nextBtn.setAttribute('aria-label', 'Next page');
  const zoomBtn = el(doc, 'button', 'btn', 'Fit');
  zoomBtn.type = 'button';
  zoomBtn.title = 'Cycle zoom (Fit / 100% / 150% / 200%)';

  const fileInput = el(doc, 'input', 'book-reader-file-input');
  fileInput.type = 'file';
  fileInput.multiple = true;
  fileInput.accept = ACCEPT_EXTS;
  fileInput.hidden = true;

  const addBtn = el(doc, 'button', 'btn', '+ Add files');
  addBtn.type = 'button';
  addBtn.title = 'Add maps, artwork images, or .cbz/.cbr archives to pair with this book';
  const removeBtn = el(doc, 'button', 'btn', 'Remove');
  removeBtn.type = 'button';
  removeBtn.title = 'Remove this added file from World Media (does not delete files from your folders)';
  removeBtn.hidden = true;
  const closeBtn = el(doc, 'button', 'btn btn-primary', 'Close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close maps and artwork reader');

  controls.append(prevBtn, pageInfo, nextBtn, zoomBtn, addBtn, removeBtn, closeBtn, fileInput);
  header.append(titleWrap, controls);

  // Status banner
  const statusEl = el(doc, 'div', 'book-reader-status');
  statusEl.setAttribute('role', 'status');
  statusEl.hidden = true;

  // Stage
  const stage = el(doc, 'div', 'book-reader-stage');
  const img = el(doc, 'img', 'book-reader-img');
  img.alt = '';
  img.draggable = false;
  img.hidden = true;

  const emptyBox = el(doc, 'div', 'book-reader-empty');
  const emptyHeading = el(doc, 'div', 'book-reader-empty-title', 'Add maps or artwork to pair with this book');
  const emptyHint = el(
    doc,
    'p',
    'book-reader-empty-hint',
    'Loose images and .cbz / .cbr archives inside this book folder (or an Artwork & Maps subfolder) are picked up automatically, or drag and drop files right here.',
  );
  const emptyAddBtn = el(doc, 'button', 'btn btn-primary', 'Add maps, artwork, or .cbz / .cbr...');
  emptyAddBtn.type = 'button';
  emptyBox.append(emptyHeading, emptyHint, emptyAddBtn);

  const dropBanner = el(doc, 'div', 'book-reader-drop-banner', 'Drop images or .cbz / .cbr files to pair with this book');
  dropBanner.hidden = true;

  stage.append(img, emptyBox, dropBanner);

  // Page strip
  const strip = el(doc, 'div', 'book-reader-strip');
  strip.hidden = true;

  dialog.append(header, statusEl, stage, strip);
  // The app owns the live player height and becomes inert under EQ and Settings.
  const app = doc.getElementById?.('app');
  (app || doc.body).append(backdrop);

  function setStatus(text, isError = false) {
    statusEl.textContent = text || '';
    statusEl.hidden = !text;
    statusEl.classList.toggle('is-error', Boolean(isError));
  }

  function currentItem() {
    return items[itemIndex] || null;
  }

  function applyZoom() {
    const scale = ZOOM_STEPS[zoomIndex] || 0;
    if (scale === 0) {
      zoomBtn.textContent = 'Fit';
      img.classList.remove('is-zoomed');
      stage.classList.remove('is-zoomed');
      img.style.width = '';
      img.style.height = '';
      img.style.maxWidth = '';
      img.style.maxHeight = '';
      stage.scrollTop = 0;
      stage.scrollLeft = 0;
    } else {
      zoomBtn.textContent = `${Math.round(scale * 100)}%`;
      img.classList.add('is-zoomed');
      stage.classList.add('is-zoomed');
      img.style.width = img.hidden || !img.naturalWidth ? '' : `${Math.round(img.naturalWidth * scale)}px`;
      img.style.height = 'auto';
      img.style.maxWidth = 'none';
      img.style.maxHeight = 'none';
    }
  }

  function renderStrip() {
    const item = currentItem();
    const total = item?.page_count || 0;
    if (!item || total <= 1) {
      strip.hidden = true;
      strip.replaceChildren();
      return;
    }
    strip.hidden = false;
    const buttons = [];
    for (let i = 0; i < total; i++) {
      const btn = el(doc, 'button', `book-reader-page-btn${i === pageIndex ? ' is-active' : ''}`, String(i + 1));
      btn.type = 'button';
      btn.setAttribute('aria-label', `Page ${i + 1}`);
      if (i === pageIndex) btn.setAttribute('aria-current', 'page');
      btn.addEventListener('click', () => showPage(i));
      buttons.push(btn);
    }
    strip.replaceChildren(...buttons);
    buttons[pageIndex]?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }

  function syncChrome() {
    const item = currentItem();
    const hasItems = items.length > 0;
    itemSelect.hidden = items.length <= 1;
    if (items.length > 1) {
      itemSelect.replaceChildren(...items.map((entry, idx) => {
        const opt = el(doc, 'option');
        opt.value = String(idx);
        const suffix = entry.kind === 'archive' ? ` (${entry.page_count} ${entry.page_count === 1 ? 'page' : 'pages'})` : '';
        const prefix = entry.folder ? `[${entry.folder}] ` : '';
        opt.textContent = `${prefix}${entry.name}${suffix}`;
        if (idx === itemIndex) opt.selected = true;
        return opt;
      }));
    }
    removeBtn.hidden = !(item && item.source === 'added' && item.storage_name && bookKey);
    const total = item?.page_count || 0;
    const hasMulti = total > 1 || items.length > 1;
    prevBtn.hidden = !hasItems;
    nextBtn.hidden = !hasItems;
    pageInfo.hidden = !hasItems;
    zoomBtn.hidden = !hasItems || !total;
    if (hasItems) {
      if (total > 1) {
        pageInfo.textContent = `${pageIndex + 1} / ${total}`;
        prevBtn.disabled = pageIndex <= 0 && itemIndex <= 0;
        nextBtn.disabled = pageIndex >= total - 1 && itemIndex >= items.length - 1;
      } else {
        pageInfo.textContent = `${itemIndex + 1} / ${items.length}`;
        prevBtn.disabled = itemIndex <= 0;
        nextBtn.disabled = itemIndex >= items.length - 1;
      }
      if (!hasMulti) {
        prevBtn.disabled = true;
        nextBtn.disabled = true;
      }
    }
    emptyBox.hidden = hasItems;
    if (!hasItems) {
      img.hidden = true;
      img.removeAttribute('src');
    }
    renderStrip();
  }

  async function showPage(nextPage) {
    pageAbort?.abort();
    pageAbort = null;
    img.hidden = true;
    img.removeAttribute('src');
    applyZoom();
    stage.scrollTop = 0;
    stage.scrollLeft = 0;

    const item = currentItem();
    if (!item) {
      syncChrome();
      return;
    }
    if (item.error) {
      setStatus(item.error, true);
      syncChrome();
      return;
    }
    const total = item.page_count || 0;
    if (total <= 0) {
      setStatus('No supported images were found inside this archive.', true);
      syncChrome();
      return;
    }
    pageIndex = Math.max(0, Math.min(total - 1, nextPage));
    syncChrome();
    setStatus('');

    const cacheKey = `${item.token}:${pageIndex}`;
    function display(url) {
      img.alt = `${item.name} (page ${pageIndex + 1} of ${total})`;
      img.src = url;
      img.hidden = false;
      applyZoom();
    }
    if (blobUrls.has(cacheKey)) {
      display(blobUrls.get(cacheKey));
      return;
    }

    const controller = new AbortController();
    pageAbort = controller;
    setStatus('Loading image...');
    try {
      const blob = await api.fetchBlob(item.token, pageIndex, { signal: controller.signal });
      if (destroyed || controller.signal.aborted) return;
      if (!blob) throw new Error('Image could not be loaded.');
      display(cacheBlobUrl(cacheKey, blob));
      setStatus('');
    } catch (error) {
      if (destroyed || controller.signal.aborted || error?.name === 'AbortError') return;
      img.hidden = true;
      setStatus(error?.message || 'Could not load image.', true);
    } finally {
      if (pageAbort === controller) pageAbort = null;
    }
  }

  function step(delta) {
    const item = currentItem();
    if (!item) return;
    const total = item.page_count || 0;
    const targetPage = pageIndex + delta;
    if (targetPage >= 0 && targetPage < total) {
      void showPage(targetPage);
      return;
    }
    const targetItem = itemIndex + (delta > 0 ? 1 : -1);
    if (targetItem >= 0 && targetItem < items.length) {
      itemIndex = targetItem;
      const nextCount = items[itemIndex].page_count || 1;
      pageIndex = delta > 0 ? 0 : Math.max(0, nextCount - 1);
      zoomIndex = 0;
      void showPage(pageIndex);
    }
  }

  async function refreshList(preferToken = '') {
    listAbort?.abort();
    const controller = new AbortController();
    listAbort = controller;
    try {
      const data = await api.list({ entryId, bookKey }, { signal: controller.signal });
      if (destroyed || controller.signal.aborted) return;
      items = Array.isArray(data?.items) ? data.items : [];
      onCountChange?.(items.length);
      if (preferToken) {
        const idx = items.findIndex((entry) => entry.token === preferToken);
        itemIndex = idx >= 0 ? idx : Math.min(itemIndex, Math.max(0, items.length - 1));
      } else {
        itemIndex = Math.min(itemIndex, Math.max(0, items.length - 1));
      }
      pageIndex = 0;
      zoomIndex = 0;
      void showPage(0);
    } catch (error) {
      if (destroyed || controller.signal.aborted || error?.name === 'AbortError') return;
      setStatus(error?.message || 'Could not load companion maps and artwork.', true);
      syncChrome();
    }
  }

  async function handleFiles(fileList) {
    if (!bookKey) {
      setStatus('Save or open an audiobook from your Computer library to attach files.', true);
      return;
    }
    const chosen = [...(fileList || [])];
    if (!chosen.length) return;
    let addedCount = 0;
    let lastToken = '';
    let lastError = '';
    for (const file of chosen) {
      if (!ALLOWED_EXT_RE.test(file.name || '')) {
        lastError = `Skipped "${file.name}": only JPG, PNG, WebP, GIF, CBZ, and CBR are supported.`;
        continue;
      }
      if (file.size > MAX_CLIENT_BYTES) {
        lastError = `Skipped "${file.name}": file exceeds the 40 MB limit.`;
        continue;
      }
      setStatus(`Adding ${file.name}...`);
      try {
        const data = await fileToBase64(file);
        if (destroyed) return;
        const result = await api.add({ bookKey, filename: file.name, data });
        if (destroyed) return;
        if (result?.item?.token) lastToken = result.item.token;
        addedCount += 1;
      } catch (error) {
        if (destroyed) return;
        lastError = error?.message || `Could not add "${file.name}".`;
      }
    }
    if (addedCount > 0) {
      await refreshList(lastToken);
      if (!destroyed && lastError) setStatus(lastError, true);
    } else if (lastError) {
      setStatus(lastError, true);
    }
  }

  // Events
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));
  zoomBtn.addEventListener('click', () => {
    zoomIndex = (zoomIndex + 1) % ZOOM_STEPS.length;
    applyZoom();
  });
  img.addEventListener('load', () => applyZoom());
  itemSelect.addEventListener('change', () => {
    const next = Number(itemSelect.value);
    if (Number.isInteger(next) && next >= 0 && next < items.length) {
      itemIndex = next;
      pageIndex = 0;
      zoomIndex = 0;
      void showPage(0);
    }
  });
  addBtn.addEventListener('click', () => fileInput.click?.());
  emptyAddBtn.addEventListener('click', () => fileInput.click?.());
  fileInput.addEventListener('change', () => {
    const chosen = fileInput.files;
    void handleFiles(chosen);
    fileInput.value = '';
  });
  removeBtn.addEventListener('click', async () => {
    const item = currentItem();
    if (!item || item.source !== 'added' || !item.storage_name || !bookKey) return;
    setStatus(`Removing ${item.name}...`);
    try {
      await api.remove({ bookKey, storageName: item.storage_name });
      if (destroyed) return;
      setStatus('');
      await refreshList();
    } catch (error) {
      if (destroyed) return;
      setStatus(error?.message || 'Could not remove file.', true);
    }
  });
  closeBtn.addEventListener('click', () => closeBookReader({ restoreFocus: true }));
  let pressedInside = false;
  backdrop.addEventListener('pointerdown', (event) => { pressedInside = event.target !== backdrop; });
  backdrop.addEventListener('mousedown', (event) => { pressedInside = event.target !== backdrop; });
  backdrop.addEventListener('click', (event) => {
    const fromInside = pressedInside;
    pressedInside = false;
    if (event.target === backdrop && !fromInside) closeBookReader({ restoreFocus: true });
  });

  // Drag-and-drop onto the reader
  dialog.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    dropBanner.hidden = false;
    dialog.classList.add('is-dragover');
  });
  dialog.addEventListener('dragover', (event) => {
    event.preventDefault();
  });
  dialog.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropBanner.hidden = true;
      dialog.classList.remove('is-dragover');
    }
  });
  dialog.addEventListener('drop', (event) => {
    dragDepth = 0;
    dropBanner.hidden = true;
    dialog.classList.remove('is-dragover');
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    if (!Array.from(files).some(file => ALLOWED_EXT_RE.test(file.name))
        && (pickPlaylistFile(files) || mediaFiles(files).length)) {
      closeBookReader();
      return;
    }
    event.preventDefault();
    void handleFiles(files);
  });

  // Click-drag pan when zoomed
  stage.addEventListener('pointerdown', (event) => {
    if (ZOOM_STEPS[zoomIndex] === 0 || event.button !== 0 || event.target !== img) return;
    panState = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    stage.classList.add('is-panning');
  });
  const onPointerMove = (event) => {
    if (!panState) return;
    stage.scrollLeft = panState.left - (event.clientX - panState.x);
    stage.scrollTop = panState.top - (event.clientY - panState.y);
  };
  const onPointerUp = () => {
    if (!panState) return;
    panState = null;
    stage.classList.remove('is-panning');
  };

  const onKeydown = (event) => {
    if (app?.inert || event.defaultPrevented || event.isComposing
        || doc.querySelector?.('dialog[open], #eq-overlay:not([hidden]), .modal-backdrop:not([hidden]), .layout-popover:not([hidden]), #song-log-panel:not([hidden])')) return;
    if (event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll('button, select, input, [tabindex]')].filter(node =>
        !node.disabled && node.tabIndex >= 0 && !node.closest('[hidden], [inert]') && node.getClientRects().length);
      const first = controls[0] || closeBtn;
      const last = controls.at(-1) || closeBtn;
      if (!controls.includes(doc.activeElement) || doc.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
      return;
    }
    if (event.key === 'Escape') {
      // Native pickers normally consume Escape themselves. A closed select
      // keeps focus after a choice and must still let Escape close the reader.
      if (event.target === itemSelect || doc.activeElement === itemSelect) {
        try { if (itemSelect.matches(':open')) return; } catch { /* Older WebViews lack :open. */ }
      }
      event.preventDefault();
      event.stopPropagation();
      closeBookReader({ restoreFocus: true });
      return;
    }
    if (event.target?.tagName === 'SELECT' || event.target?.tagName === 'INPUT') return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'Home' && currentItem()?.page_count > 1) {
      event.preventDefault();
      void showPage(0);
    } else if (event.key === 'End' && currentItem()?.page_count > 1) {
      event.preventDefault();
      void showPage(currentItem().page_count - 1);
    }
  };

  const win = doc.defaultView || globalThis;
  doc.addEventListener?.('keydown', onKeydown, { capture: true });
  win?.addEventListener?.('pointermove', onPointerMove);
  win?.addEventListener?.('pointerup', onPointerUp);

  const instance = {
    backdrop,
    dialog,
    refresh: refreshList,
    addFiles: handleFiles,
    destroy(restoreFocus = false) {
      if (destroyed) return;
      destroyed = true;
      pageAbort?.abort();
      listAbort?.abort();
      doc.removeEventListener?.('keydown', onKeydown, { capture: true });
      win?.removeEventListener?.('pointermove', onPointerMove);
      win?.removeEventListener?.('pointerup', onPointerUp);
      revokeAllBlobs();
      backdrop.remove();
      if (restoreFocus) opener?.focus?.();
    },
  };
  activeReader = instance;
  syncChrome();
  void refreshList();
  closeBtn.focus?.();
  return instance;
}
