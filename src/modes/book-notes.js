import { MAX_BOOK_NOTE_CHARS, readBookNote, saveBookNote } from '../lib/book-notes.js';

let activeNotes = null;

export function closeBookNotes() {
  activeNotes?.close();
}

export function openBookNotes({ doc = globalThis.document, bookKey, bookTitle = 'Audiobook', opener = null, onSaved } = {}) {
  if (!doc || !bookKey) return null;
  if (activeNotes) activeNotes.close();

  const useDialog = typeof doc.createElement === 'function';
  if (!useDialog) return null;
  const dialog = doc.createElement('dialog');
  dialog.className = 'book-notes-dialog';
  dialog.setAttribute('aria-label', `Notes for ${bookTitle}`);

  const header = doc.createElement('div');
  header.className = 'book-notes-header';
  const heading = doc.createElement('h3');
  heading.className = 'book-notes-title';
  heading.textContent = `Notes - ${bookTitle}`;
  heading.title = bookTitle;
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn book-notes-close';
  closeBtn.textContent = 'Close';
  header.append(heading, closeBtn);

  const form = doc.createElement('form');
  form.className = 'book-notes-form';

  const textarea = doc.createElement('textarea');
  textarea.className = 'book-notes-textarea';
  textarea.rows = 8;
  textarea.maxLength = MAX_BOOK_NOTE_CHARS;
  textarea.placeholder = 'Write notes, character reminders, or quotes for this audiobook...';
  textarea.setAttribute('aria-label', `Notes for ${bookTitle}`);
  const initial = readBookNote(bookKey);
  textarea.value = initial;

  const footer = doc.createElement('div');
  footer.className = 'book-notes-footer';
  const meta = doc.createElement('span');
  meta.className = 'book-notes-status';
  meta.setAttribute('role', 'status');

  const actions = doc.createElement('div');
  actions.className = 'book-notes-actions';
  const clearBtn = doc.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn';
  clearBtn.textContent = 'Clear';
  clearBtn.hidden = !initial;
  const saveBtn = doc.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save';
  actions.append(clearBtn, saveBtn);
  footer.append(meta, actions);

  form.append(textarea, footer);
  dialog.append(header, form);
  (doc.body || doc.documentElement)?.append(dialog);

  let closed = false;
  const listeners = new AbortController();
  const listen = { signal: listeners.signal };
  function updateCount(statusText = '') {
    const len = textarea.value.length;
    meta.textContent = statusText || `${len} / ${MAX_BOOK_NOTE_CHARS}`;
    clearBtn.hidden = !textarea.value.trim();
  }
  updateCount();

  function close() {
    if (closed) return;
    closed = true;
    listeners.abort();
    if (activeNotes?.dialog === dialog) activeNotes = null;
    try { dialog.close?.(); } catch (_) {}
    dialog.remove();
    opener?.focus?.();
  }

  function persist(text, { closeAfter = true, statusText = '', errorText = 'Could not save note (storage full).' } = {}) {
    const res = saveBookNote(bookKey, text);
    if (!res.ok) {
      updateCount(res.error || errorText);
      return false;
    }
    textarea.value = res.text;
    onSaved?.(res.text);
    if (closeAfter) {
      close();
    } else {
      updateCount(statusText);
      textarea.focus?.();
    }
    return true;
  }

  closeBtn.addEventListener('click', close, listen);
  clearBtn.addEventListener('click', () => {
    persist('', {
      closeAfter: false,
      statusText: 'Cleared.',
      errorText: 'Could not clear notes.',
    });
  }, listen);
  textarea.addEventListener('input', () => updateCount(), listen);
  textarea.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      persist(textarea.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }, listen);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    persist(textarea.value);
  }, listen);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  }, listen);
  dialog.addEventListener('close', close, listen);

  // Native dialogs retarget backdrop clicks to the dialog itself. A resize drag
  // can do the same even though the press began inside the dialog's bounds.
  function isBackdrop(event) {
    if (event.target !== dialog) return false;
    const { left, top, right, bottom } = dialog.getBoundingClientRect();
    const { clientX, clientY } = event;
    return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
  }
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    if (event.isPrimary && event.button === 0) pressedOutside = isBackdrop(event);
  }, { ...listen, capture: true });
  dialog.addEventListener('pointercancel', () => { pressedOutside = false; }, listen);
  dialog.addEventListener('click', (event) => {
    const dismiss = pressedOutside && isBackdrop(event);
    pressedOutside = false;
    if (dismiss) close();
  }, listen);

  if (typeof dialog.showModal === 'function') {
    try { dialog.showModal(); } catch (_) {}
  }
  textarea.focus?.();
  activeNotes = { dialog, close };
  return activeNotes;
}
