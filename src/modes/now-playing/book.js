import { getCurrentItem as appCurrentItem, getPlaybackActionCount } from '../../lib/player.js';
import { onBookNotesChange, readBookNote } from '../../lib/book-notes.js';
import { listComputerBookExtras } from '../../lib/computer-client.js';
import { durationText } from '../../lib/computer-catalog.js';
import { closeBookNotes, openBookNotes } from '../book-notes.js';
import { openBookReader } from '../book-reader.js';
import { chapterIndexAt, normalizeChapters } from '../computer-chapters.js';
import { isComputerItem } from '../../lib/item-model.js';

let lastLiveResume = { session: -1, itemId: '', target: null };

export function createBookController(ctx, syncWideBookmarks) {
  const { deps, doc, make, append, listen, setText, stops } = ctx;
  const bookmarkSection = make('section', 'np-bookmarks', { 'aria-labelledby': 'np-bookmarks-heading' });
  const bookmarkAdd = make('button', 'btn np-bookmark-add', { type: 'button' }, '+ Bookmark');
  const bookmarkResume = make('button', 'btn np-bookmark-resume', { type: 'button' });
  const bookExtrasBtn = make('button', 'btn np-book-extras-btn', {
    type: 'button',
    title: 'View or drop maps, artwork, and .cbz/.cbr files for this book',
  }, 'Media');
  const bookNotesBtn = make('button', 'btn np-book-notes-btn', {
    type: 'button',
    title: 'Add notes for this audiobook',
  }, 'Notes');
  const bookmarkStatus = make('span', 'np-bookmark-status', { role: 'status' });
  const bookmarkList = make('div', 'np-bookmark-list');
  append(bookmarkSection, append(make('div', 'np-bookmark-header'),
    make('h3', 'np-label', { id: 'np-bookmarks-heading' }, 'Bookmarks'),
    bookmarkAdd, bookmarkResume, bookExtrasBtn, bookNotesBtn, bookmarkStatus), bookmarkList);
  bookmarkSection.hidden = true;
  bookmarkResume.hidden = true;

  let bookmarkTimer = null;
  let bookKey = '';
  let bookEntryId = '';
  let bookmarkFile = null;
  let bookExtrasAbort = null;
  let bookmarkRevision = 0;
  let savedResume = null;

  function liveBookPosition() {
    const live = deps.getPlaybackPosition();
    return live && live.itemId === bookmarkFile && Number.isFinite(live.position) && live.position >= 0
      ? live.position : null;
  }

  function clearSavedResume() {
    savedResume = null;
    if (sharedResumeSession() != null && lastLiveResume.itemId === bookmarkFile) {
      lastLiveResume = { ...lastLiveResume, target: null };
    }
  }

  function sharedResumeSession() {
    if (typeof deps.getPlaybackSession === 'function') {
      const value = deps.getPlaybackSession();
      return Number.isFinite(value) ? value : null;
    }
    return deps.getCurrentItem === appCurrentItem ? getPlaybackActionCount() : null;
  }

  function syncResume() {
    const pos = savedResume ? liveBookPosition() : null;
    if (pos != null && savedResume && Math.abs(savedResume.position - pos) <= 5) clearSavedResume();
    bookmarkResume.hidden = pos == null || !savedResume || savedResume.itemId !== bookmarkFile;
    if (!bookmarkResume.hidden) setText(bookmarkResume, `Resume ${durationText(savedResume.position)}`);
  }

  function currentBookmarks() {
    return bookKey ? deps.listBookBookmarks(bookKey).filter(mark => mark.fileId === bookmarkFile) : [];
  }

  function renderBookmarks() {
    bookmarkRevision++;
    const marks = currentBookmarks();
    bookmarkList.replaceChildren(...marks.map(mark => {
      const time = durationText(mark.position);
      const jump = make('button', 'np-bookmark-jump', {
        type: 'button', title: mark.label ? `${time} - ${mark.label}` : time,
        'aria-label': `Jump to bookmark at ${time}`,
      });
      jump.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">'
        + '<path d="M4 2h8v12l-4-3-4 3z"/></svg>';
      append(jump, make('span', '', null, time));
      const remove = make('button', 'np-bookmark-remove', {
        type: 'button', 'aria-label': `Remove bookmark at ${time}`,
      });
      remove.innerHTML = '&#215;';
      jump.addEventListener('click', () => {
        if (!ctx.destroyed && deps.getCurrentItem()?.id === mark.fileId) {
          deps.seekToPosition(mark.position);
          syncResume();
        }
      });
      remove.addEventListener('click', () => {
        if (!ctx.destroyed && deps.getCurrentItem()?.id === mark.fileId) {
          const revision = bookmarkRevision;
          deps.removeBookBookmark(bookKey, mark.id);
          if (revision === bookmarkRevision) renderBookmarks();
          bookmarkAdd.focus?.();
        }
      });
      return append(make('span', 'np-bookmark-chip'), jump, remove);
    }));
    syncWideBookmarks();
  }

  function clearBookmarkStatus() {
    if (bookmarkTimer !== null) deps.clearTimer(bookmarkTimer);
    bookmarkTimer = null;
    setText(bookmarkStatus, '');
  }

  function syncBook(item) {
    const comp = isComputerItem(item) ? item._extra?.computer : null;
    const nextKey = comp?.kind === 'Audiobook' ? comp.bookKey || '' : '';
    const nextFile = nextKey ? item.id : null;
    if (nextKey !== bookKey || nextFile !== bookmarkFile) {
      clearBookmarkStatus();
      if (nextFile !== bookmarkFile) {
        const session = sharedResumeSession();
        if (nextFile && session != null && lastLiveResume.session === session && lastLiveResume.itemId === nextFile) {
          savedResume = lastLiveResume.target;
        } else {
          const saved = nextFile && deps.readBookResumeByKey(nextKey, nextFile);
          const live = nextFile ? deps.getPlaybackPosition() : null;
          const livePos = live && live.itemId === nextFile && Number.isFinite(live.position) ? live.position : null;
          const rollingCheckpoint = saved && livePos != null && livePos >= saved.position && livePos - saved.position <= 20;
          savedResume = saved && saved.fileId === nextFile && !rollingCheckpoint
            ? { itemId: nextFile, position: saved.position } : null;
          if (nextFile && session != null) {
            lastLiveResume = { session, itemId: nextFile, target: savedResume };
          }
        }
      }
      bookKey = nextKey;
      bookEntryId = nextKey ? (comp?.entryId || item.id.replace(/^computer:/, '')) : '';
      bookmarkFile = nextFile;
      bookmarkSection.hidden = !bookKey;
      syncBookNotesBtn();
      setText(bookExtrasBtn, 'Media');
      bookExtrasAbort?.abort();
      bookExtrasAbort = null;
      if (bookKey && bookEntryId && globalThis.location?.origin?.startsWith?.('http')) {
        const controller = new AbortController();
        bookExtrasAbort = controller;
        listComputerBookExtras({ entryId: bookEntryId, bookKey }, { signal: controller.signal })
          .then((data) => {
            if (ctx.destroyed || controller.signal.aborted) return;
            const count = Array.isArray(data?.items) ? data.items.length : 0;
            if (count > 0) setText(bookExtrasBtn, `Media (${count})`);
          })
          .catch(() => {});
      }
      renderBookmarks();
      if (bookKey) {
        doc.addEventListener?.('timeupdate', syncResume, { capture: true });
        doc.addEventListener?.('seeked', syncResume, { capture: true });
      } else {
        stopResumeUpdates();
      }
    }
    syncResume();
  }

  listen(bookmarkAdd, 'click', () => {
    const item = deps.getCurrentItem();
    if (!bookKey || item?.id !== bookmarkFile) return;
    const position = liveBookPosition();
    if (position == null) return;
    const chapters = normalizeChapters(item._extra.computer.chapters);
    const label = chapters[chapterIndexAt(chapters, position)]?.title || '';
    const revision = bookmarkRevision;
    const saved = deps.addBookBookmark(bookKey, { fileId: item.id, position, label });
    if (revision === bookmarkRevision) renderBookmarks();
    clearBookmarkStatus();
    setText(bookmarkStatus, saved === null ? 'Could not save bookmark' : `Bookmarked ${durationText(position)}`);
    bookmarkTimer = deps.setTimer(clearBookmarkStatus, 2500);
  });
  listen(bookmarkResume, 'click', () => {
    if (bookKey && !bookmarkResume.hidden && deps.getCurrentItem()?.id === bookmarkFile) {
      const position = savedResume.position;
      clearSavedResume();
      deps.seekToPosition(position);
      syncResume();
    }
  });
  listen(bookExtrasBtn, 'click', () => {
    if (!bookKey) return;
    const item = deps.getCurrentItem();
    openBookReader({
      doc,
      bookKey,
      entryId: bookEntryId,
      bookTitle: item?.title || 'Audiobook',
      opener: bookExtrasBtn,
      onCountChange: (count) => setText(bookExtrasBtn, count > 0 ? `Media (${count})` : 'Media'),
    });
  });
  listen(bookExtrasBtn, 'dragover', (event) => event.preventDefault());
  listen(bookExtrasBtn, 'drop', (event) => {
    event.preventDefault();
    const dropped = event.dataTransfer?.files;
    if (!bookKey || !dropped?.length) return;
    const item = deps.getCurrentItem();
    const reader = openBookReader({
      doc,
      bookKey,
      entryId: bookEntryId,
      bookTitle: item?.title || 'Audiobook',
      opener: bookExtrasBtn,
      onCountChange: (count) => setText(bookExtrasBtn, count > 0 ? `Media (${count})` : 'Media'),
    });
    void reader?.addFiles?.(dropped);
  });
  function syncBookNotesBtn() {
    const savedNote = bookKey ? readBookNote(bookKey) : '';
    bookNotesBtn.classList.toggle('has-note', Boolean(savedNote));
    bookNotesBtn.title = savedNote ? 'Edit your saved notes for this audiobook' : 'Add notes for this audiobook';
  }
  listen(bookNotesBtn, 'click', () => {
    if (!bookKey) return;
    const item = deps.getCurrentItem();
    openBookNotes({
      doc,
      bookKey,
      bookTitle: item?.title || 'Audiobook',
      opener: bookNotesBtn,
    });
  });
  stops.push(onBookNotesChange((key) => {
    if (bookKey && (!key || key === bookKey)) syncBookNotesBtn();
  }));
  stops.push(deps.onBookBookmarksChange(key => {
    if (bookKey && (!key || key === bookKey)) renderBookmarks();
  }));
  function stopResumeUpdates() {
    doc.removeEventListener?.('timeupdate', syncResume, { capture: true });
    doc.removeEventListener?.('seeked', syncResume, { capture: true });
  }
  stops.push(() => {
    bookExtrasAbort?.abort();
    bookExtrasAbort = null;
    closeBookNotes();
    stopResumeUpdates();
    clearBookmarkStatus();
    bookmarkList.replaceChildren();
  });

  return {
    bookmarkSection, syncBook, currentBookmarks,
    get timerPending() { return bookmarkTimer !== null; },
  };
}
