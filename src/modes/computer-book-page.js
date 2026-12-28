import { mediaFiles } from '../lib/computer-dropped-files.js';
import { pickPictureFile, pickPlaylistFile } from '../lib/playlist-drop.js';
import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget } from '../lib/eq-computer-pins.js';
import { listComputerBookExtras } from '../lib/computer-client.js';
import {
  addBookBookmark, listBookBookmarks, onBookBookmarksChange, removeBookBookmark, restoreBookBookmark,
} from '../lib/book-bookmarks.js';
import { onBookNotesChange, readBookNote } from '../lib/book-notes.js';
import { closeBookNotes, openBookNotes } from './book-notes.js';
import { openBookReader } from './book-reader.js';
import {
  computerItemId, durationText, durationTooltip, entrySearch, fileName, totalDurationText, totalLengthText,
} from '../lib/computer-catalog.js';
import { bookResumeInfo } from '../lib/computer-play.js';
import { onPartResumeChange } from '../lib/part-resume.js';
import { computerCover, offlineBadge, restoreDetailAction, tagDetailActions } from './computer-albums.js';
import { chapterIndexAt, createChapterTracker, normalizeChapters } from './computer-chapters.js';
import { computerTableSort, mountComputerTable, SONG_COLUMNS } from './computer-table.js';
import { computerFileStar, computerGroupStar } from './computer-star.js';
import { actionColumn, element, button, titled, detailPage, update } from './computer-groups.js';

const SVG = 'http://www.w3.org/2000/svg';
const UNDO_MS = 6_000;
// Longest wait for a Play click to turn into playback before Resume may show.
const START_GRACE_MS = 8_000;

// A small bookmark ribbon. Pages without SVG support get a CSS-drawn span.
function bookmarkIcon(doc, filled) {
  if (typeof doc.createElementNS !== 'function') {
    const icon = element(doc, 'span', `computer-book-mark-icon${filled ? ' is-filled' : ''}`);
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }
  const icon = doc.createElementNS(SVG, 'svg');
  icon.setAttribute('class', 'computer-book-mark-icon');
  icon.setAttribute('viewBox', '0 0 12 14');
  icon.setAttribute('width', '12');
  icon.setAttribute('height', '14');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M2.5 1.5h7a1 1 0 0 1 1 1v10l-4.5-3-4.5 3v-10a1 1 0 0 1 1-1z');
  path.setAttribute('fill', filled ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linejoin', 'round');
  icon.append(path);
  return icon;
}

function playIcon(doc) {
  if (typeof doc.createElementNS !== 'function') {
    const icon = element(doc, 'span', 'computer-book-play-triangle');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }
  const icon = doc.createElementNS(SVG, 'svg');
  icon.setAttribute('class', 'computer-book-play-triangle');
  icon.setAttribute('viewBox', '0 0 14 14');
  icon.setAttribute('width', '12');
  icon.setAttribute('height', '12');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M3.5 2 12 7 3.5 12Z');
  path.setAttribute('fill', 'currentColor');
  icon.append(path);
  return icon;
}

export function mountBookPage(host, book, {
  onBack, playBook, currentId, isPlaying, technical, loadImage, windowOptions, saved, query, empty, offline, onOffline, missing, onMissing,
  playbackPosition, seekTo, restoreFocus, restorePageFocus = restoreFocus,
}) {
  const doc = host.ownerDocument;
  const { page, header, back, focus } = detailPage(host, book, onBack);
  const hero = element(doc, 'div', 'computer-album-hero computer-book-hero');
  const { tile, dispose } = computerCover(doc, book, { loadImage, large: true, priority: 30 });
  const details = element(doc, 'div', 'computer-album-details');
  const single = book.entries.length === 1;
  const first = book.entries[0];
  const chapters = single ? normalizeChapters(first.chapters) : [];
  const chapterList = chapters.length > 0;
  const files = new Map(book.entries.map((entry, index) => [computerItemId(entry), { entry, index }]));

  // Where a position sits in the book, for tooltips and bookmark labels.
  function placeName(fileId, position) {
    const file = files.get(fileId);
    if (!file) return '';
    if (chapterList) {
      const index = chapterIndexAt(chapters, position);
      if (index >= 0) return chapters[index].title || `Chapter ${index + 1}`;
    }
    return file.entry.title || fileName(file.entry) || '';
  }

  const progressRow = element(doc, 'div', 'computer-book-progress-row');
  const progressBar = element(doc, 'div', 'computer-book-progress');
  progressBar.setAttribute('role', 'progressbar');
  progressBar.setAttribute('aria-label', 'Listening progress');
  progressBar.setAttribute('aria-valuemin', '0');
  progressBar.setAttribute('aria-valuemax', '100');
  const progressFill = element(doc, 'span', 'computer-book-progress-fill');
  progressBar.append(progressFill);
  const progressText = element(doc, 'span', 'computer-book-progress-text computer-quiet');
  progressRow.append(progressBar, progressText);

  const marksRow = element(doc, 'div', 'computer-book-marks-row');
  const playButton = button(doc, 'Resume', () => {
    tracker?.clearPin();
    startBook(undefined, undefined, playButton);
  }, true);
  playButton.className += ' computer-book-play';
  playButton.hidden = true;
  const addMark = element(doc, 'button', 'btn computer-book-add-bookmark');
  addMark.type = 'button';
  addMark.append(bookmarkIcon(doc, false), element(doc, 'span', '', '+ Bookmark'));
  const marks = element(doc, 'div', 'computer-book-bookmarks');
  marks.setAttribute('role', 'group');
  marks.setAttribute('aria-label', 'Bookmarks');
  const status = element(doc, 'div', 'computer-book-bookmark-status');
  status.setAttribute('role', 'status');
  // Resume comes and goes with playback, so it sits after + Bookmark and the
  // bookmark chips; showing or hiding it never moves them.
  marksRow.append(addMark, marks, playButton, status);

  details.append(titled(element(doc, 'h2', 'computer-detail-title', book.title), book.title, book.error));
  if (book.entries.length && book.entries.every(entry => offline?.(entry))) details.append(offlineBadge(doc));
  details.append(
    titled(element(doc, 'div', 'computer-card-title', book.author), book.author),
    titled(element(doc, 'div', 'computer-card-title', book.narrator ? `Narrator ${book.narrator}` : ''), book.narrator),
    titled(element(doc, 'div', 'computer-quiet', totalLengthText(book)), durationTooltip(book)),
    progressRow,
    marksRow,
  );
  const fromStart = element(doc, 'button', 'btn computer-book-from-start computer-book-play-icon');
  fromStart.type = 'button';
  fromStart.title = 'Play from start';
  fromStart.setAttribute('aria-label', 'Play from start');
  fromStart.append(playIcon(doc));
  fromStart.addEventListener('click', () => {
    tracker?.clearPin();
    startBook(0, { startAt: 0 }, fromStart);
  });
  const extrasLabel = (count) => (count > 0 ? `Media (${count})` : 'Media');
  const extrasBtn = button(doc, 'Media', () => {
    openBookReader({
      doc,
      bookKey: book.key,
      entryId: first.id,
      bookTitle: book.title,
      opener: extrasBtn,
      onCountChange: (count) => {
        extrasBtn.textContent = extrasLabel(count);
      },
    });
  });
  extrasBtn.className += ' computer-book-extras-btn';
  extrasBtn.title = 'View or drop maps, artwork, and .cbz/.cbr files for this book';
  function acceptExtrasDrag(event) {
    if (!event.dataTransfer?.types?.includes('Files') && !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
  extrasBtn.addEventListener('dragenter', acceptExtrasDrag);
  extrasBtn.addEventListener('dragover', acceptExtrasDrag);
  extrasBtn.addEventListener('drop', (event) => {
    const dropped = event.dataTransfer?.files;
    if (!dropped?.length) return;
    if (!pickPictureFile(dropped) && !Array.from(dropped).some(file => /\.cb[rz]$/i.test(file.name))
        && (pickPlaylistFile(dropped) || mediaFiles(dropped).length)) return;
    event.preventDefault();
    const reader = openBookReader({
      doc,
      bookKey: book.key,
      entryId: first.id,
      bookTitle: book.title,
      opener: extrasBtn,
      onCountChange: (count) => {
        extrasBtn.textContent = extrasLabel(count);
      },
    });
    void reader?.addFiles?.(dropped);
  });
  let extrasAbort = null;
  if (first?.id && globalThis.location?.origin?.startsWith?.('http')) {
    extrasAbort = new AbortController();
    listComputerBookExtras({ entryId: first.id, bookKey: book.key }, { signal: extrasAbort.signal })
      .then((data) => {
        const count = Array.isArray(data?.items) ? data.items.length : 0;
        if (!extrasAbort.signal.aborted && count > 0) extrasBtn.textContent = extrasLabel(count);
      })
      .catch(() => {});
  }
  const notesBtn = button(doc, 'Notes', () => {
    openBookNotes({
      doc,
      bookKey: book.key,
      bookTitle: book.title,
      opener: notesBtn,
    });
  });
  notesBtn.className += ' computer-book-notes-btn';
  function syncNotesBtn() {
    const savedNote = readBookNote(book.key);
    notesBtn.classList.toggle('has-note', Boolean(savedNote));
    notesBtn.title = savedNote ? 'Edit your saved notes for this audiobook' : 'Add notes for this audiobook';
  }
  syncNotesBtn();
  const unsubscribeNotes = onBookNotesChange((key) => {
    if (!key || key === book.key) syncNotesBtn();
  });
  header.append(fromStart, extrasBtn, notesBtn);
  hero.append(tile, details);
  const star = single ? computerFileStar(header, first, book.title) : computerGroupStar(doc, book.entries, book.title);
  header.append(star.button);
  const eqTarget = containerTarget('audiobooks', book);
  const dropRegion = element(doc, 'div', 'computer-detail-drop-region');
  dropRegion.append(header, hero);
  page.append(dropRegion);
  computerEqControl(dropRegion, header, eqTarget);
  tagDetailActions(header, 'bookAction', {
    back, resume: playButton, start: fromStart, 'add-mark': addMark, media: extrasBtn, notes: notesBtn, star: star.button,
  });

  function isPlayingThisBook() {
    const activeId = currentId?.();
    if (!activeId || !files.has(activeId)) return false;
    return typeof isPlaying === 'function' ? isPlaying() === true : false;
  }

  // Between a Play click on this page and the player's "playing" event, the
  // old track stops, the position is saved and the new file loads, all while
  // isPlaying() is false. Without this guard Resume would flash for that gap.
  let starting = null;
  function endStarting() {
    if (!starting) return;
    clearTimeout(starting.timer);
    starting = null;
  }
  function startingThisBook() {
    if (!starting) return false;
    if (isPlayingThisBook()) {
      // Still the stream from before the click; the new one has not begun.
      if (!starting.stopped && !starting.settled) return true;
      // Playback is up; from here a pause shows Resume the usual way.
      endStarting();
      return false;
    }
    starting.stopped = true;
    if (starting.settled) {
      const activeId = currentId?.();
      // The play request finished without this book being the current item:
      // it failed or something else took over.
      if (!activeId || !files.has(activeId)) {
        endStarting();
        return false;
      }
    }
    return true;
  }
  function startBook(index, opts, target) {
    index ??= resume?.index;
    const chosen = book.entries[index];
    if (offline?.(chosen)) {
      onOffline?.(target);
      return false;
    }
    if (chosen?.missing || missing?.(chosen)) {
      onMissing?.(target);
      return false;
    }
    const restoreResume = target === playButton && doc.activeElement === playButton;
    endStarting();
    const attempt = { settled: false, stopped: false, timer: undefined };
    starting = attempt;
    // Loading never takes this long; stop hiding Resume if playback stalls.
    attempt.timer = setTimeout(() => {
      if (starting !== attempt) return;
      starting = null;
      syncResume();
    }, START_GRACE_MS);
    syncResume();
    if (restoreResume) attempt.resumeFallback = doc.activeElement;
    function finishStart(refused) {
      if (starting !== attempt) return;
      endStarting();
      syncResume();
      if (refused && restoreResume && !playButton.hidden && doc.activeElement === attempt.resumeFallback) playButton.focus();
    }
    let result;
    try {
      result = playBook(book, index, opts, target);
    } catch (error) {
      finishStart(true);
      throw error;
    }
    if (typeof result?.then !== 'function') {
      // Nothing left to wait for: an immediate refusal or a synchronous player.
      finishStart(result === false);
      return result;
    }
    result.then(value => {
      if (starting !== attempt) return;
      if (value === false) return finishStart(true);
      attempt.settled = true;
      syncResume();
    }, () => finishStart(true));
    return result;
  }

  let resume = null;
  function syncResume() {
    resume = bookResumeInfo(book);
    // Always ask, so the startup guard ends as soon as playback is up.
    const startingNow = startingThisBook();
    const showResume = Boolean(resume && !startingNow && !isPlayingThisBook());
    const wasFocused = !showResume && doc.activeElement === playButton;
    playButton.hidden = !showResume;
    if (showResume) {
      const label = `Resume ${durationText(resume.elapsed)}`;
      if (playButton.textContent !== label) playButton.textContent = label;
      playButton.title = `Resume from ${placeName(resume.fileId, resume.position) || 'where you stopped'}`;
    } else {
      playButton.title = '';
    }
    const shown = Boolean(resume && resume.total > 0 && resume.progress > 0);
    progressRow.hidden = !shown;
    if (shown) {
      const percent = Math.min(99, Math.floor(resume.progress * 100));
      progressFill.style.width = `${(resume.progress * 100).toFixed(2)}%`;
      progressBar.setAttribute('aria-valuenow', String(percent));
      const left = resume.remaining >= 60 ? ` - ${totalDurationText(resume.remaining)} left` : '';
      progressText.textContent = `${percent}%${left}`;
      progressBar.setAttribute('aria-valuetext', progressText.textContent);
    }
    syncAddMark();
    if (wasFocused) {
      if (!addMark.disabled) addMark.focus();
      else fromStart.focus();
    }
  }

  // The live position wins while this book plays; otherwise the saved spot.
  function bookmarkTarget() {
    const live = playbackPosition?.();
    if (live && files.has(live.itemId) && Number.isFinite(live.position)) {
      return { fileId: live.itemId, position: live.position, label: placeName(live.itemId, live.position) };
    }
    if (resume) return { fileId: resume.fileId, position: resume.position, label: placeName(resume.fileId, resume.position) };
    return null;
  }

  function syncAddMark() {
    const target = bookmarkTarget();
    addMark.disabled = !target;
    addMark.title = target ? `Bookmark ${durationText(target.position)}` : 'Play this book to add a bookmark';
  }

  addMark.addEventListener('click', () => {
    const target = bookmarkTarget();
    if (!target) {
      syncAddMark();
      return;
    }
    if (addBookBookmark(book.key, target)) clearStatus();
    else showStatus('The bookmark could not be saved.');
  });

  let statusTimer;
  function clearStatus(refocus = true) {
    clearTimeout(statusTimer);
    statusTimer = undefined;
    const hadFocus = refocus && status.contains(doc.activeElement);
    status.replaceChildren();
    // Keep keyboard focus on the page when the Undo button goes away.
    if (hadFocus) {
      if (addMark.disabled) focus();
      else addMark.focus();
    }
  }

  function showStatus(message, undo) {
    clearStatus();
    status.append(element(doc, 'span', '', message));
    if (undo) status.append(undo);
    statusTimer = setTimeout(clearStatus, UNDO_MS);
  }

  function jump(mark, target) {
    tracker?.clearPin();
    if (seekTo && currentId?.() === mark.fileId && seekTo(mark.position) !== false) return;
    const file = files.get(mark.fileId);
    if (!file) {
      showStatus('That part of the book is no longer in your folders.');
      return;
    }
    startBook(file.index, { startAt: mark.position }, target);
  }

  function remove(mark) {
    const removed = removeBookBookmark(book.key, mark.id);
    if (!removed) return;
    const undo = button(doc, 'Undo', () => {
      clearStatus();
      if (!restoreBookBookmark(book.key, removed)) {
        showStatus('Bookmark could not be restored.');
        return;
      }
      for (const item of marks.children) {
        if (item.children[0]?.dataset?.bookmarkId === removed.id) item.children[0].focus();
      }
    });
    undo.className += ' computer-book-bookmark-undo';
    undo.dataset.bookAction = 'undo';
    showStatus('Bookmark removed', undo);
    undo.focus();
  }

  function drawMarks() {
    const list = listBookBookmarks(book.key).filter((mark) => files.has(mark.fileId));
    const focused = marks.contains(doc.activeElement) ? doc.activeElement?.dataset : undefined;
    marks.replaceChildren(...list.map((mark) => {
      const time = durationText(mark.position);
      const where = mark.label || placeName(mark.fileId, mark.position);
      const item = element(doc, 'span', 'computer-book-bookmark-item');
      const go = element(doc, 'button', 'computer-book-bookmark');
      go.type = 'button';
      go.dataset.bookAction = 'bookmark';
      go.dataset.bookmarkId = mark.id;
      go.title = where ? `${where} - ${time}` : time;
      go.setAttribute('aria-label', where ? `Go to bookmark ${time}, ${where}` : `Go to bookmark ${time}`);
      go.append(bookmarkIcon(doc, true), element(doc, 'span', 'computer-book-bookmark-time', time));
      go.addEventListener('click', () => jump(mark, go));
      const drop = element(doc, 'button', 'computer-book-bookmark-remove', 'x');
      drop.type = 'button';
      drop.dataset.bookAction = 'remove-mark';
      drop.dataset.bookmarkId = mark.id;
      drop.title = 'Remove bookmark';
      drop.setAttribute('aria-label', `Remove bookmark at ${time}`);
      drop.addEventListener('click', () => remove(mark));
      item.append(go, drop);
      return item;
    }));
    marks.hidden = !list.length;
    if (focused) restoreDetailAction(marks, 'bookAction', focused.bookAction, focused.bookmarkId);
  }

  syncResume();
  drawMarks();
  const unsubscribeMarks = onBookBookmarksChange((key) => {
    if (!key || key === book.key) drawMarks();
  });
  const unsubscribeResume = onPartResumeChange(() => syncResume());
  const tracker = chapterList ? createChapterTracker({
    chapters, fileId: computerItemId(first), playbackPosition, doc, onChange: () => table.markPlaying(),
  }) : null;
  const rows = chapterList
    ? chapters.map(({ title, start }, index) => ({
      entry: { ...first, title: title || `Chapter ${index + 1}`, number: index + 1, start },
      key: start,
      isCurrent: () => tracker.index === index,
      action: (_options, target) => {
        if (!first.error && !first.missing && !offline?.(first) && !missing?.(first)) tracker.pin(index);
        startBook(0, { startAt: start }, target);
      },
    }))
    : book.entries.map((entry, index) => ({ entry, action: (_options, target) => startBook(index, undefined, target) }));
  const bookColumns = chapterList ? [
    { name: 'Chapter', key: (entry) => entry.number, numeric: true },
    { name: 'Title', key: (entry) => entry.title, wrap: true },
    { name: 'Start', key: (entry) => entry.start, numeric: true, text: (entry) => durationText(entry.start) },
    actionColumn,
  ] : SONG_COLUMNS;
  let bookQuery = query;
  const sort = computerTableSort(bookColumns, () => screen.updateQuery(bookQuery), saved?.sort, {
    useRegistry: !chapterList, getEntry: (row) => row.entry,
  });
  const table = mountComputerTable(page, {
    columns: bookColumns,
    onSort: sort.onSort,
    label: chapterList ? 'Chapters' : 'Book files', layout: chapterList ? 'chapters' : 'songs',
    currentId, technical, windowOptions, structured: true, offline, onOffline, missing, onMissing,
  });
  const screen = {
    ...table, focus,
    location() {
      const active = doc.activeElement;
      if (!page.contains(active)) return null;
      // Resume temporarily hands focus to a fallback while the file opens.
      const bookAction = starting?.resumeFallback === active ? 'resume' : active.dataset?.bookAction;
      const bookmarkId = active.dataset?.bookmarkId;
      if (bookAction || bookmarkId) return { top: table.position(), sort: sort.choice, bookAction, bookmarkId };
      return null;
    },
    revealEntry(id) {
      tracker?.refresh();
      return table.revealEntry(id, chapters[tracker?.index]?.start);
    },
    updateQuery(text, location) {
      bookQuery = text;
      const matches = entrySearch(text);
      const filtered = matches ? rows.filter(({ entry }) => matches(entry)) : rows;
      const visible = sort.apply(filtered);
      update(table, visible, location, { table: true, sort: sort.choice });
      table.viewport.hidden = !visible.length;
      screen.empty = visible.length ? '' : empty(chapterList ? 'chapters' : 'files');
    },
    markPlaying() {
      if (tracker) tracker.refresh();
      else table.markPlaying();
      syncResume();
    },
    markFavorites() { star?.sync(); table.markFavorites(); },
    destroy() {
      endStarting();
      tracker?.destroy();
      extrasAbort?.abort();
      closeBookNotes();
      clearStatus(false);
      unsubscribeMarks();
      unsubscribeNotes();
      unsubscribeResume();
      dispose?.();
      table.destroy();
      page.remove();
    },
  };
  screen.updateQuery(query, saved);
  tracker?.refresh();
  if (restorePageFocus) {
    const action = saved?.bookAction ?? (saved?.bookmarkId ? 'bookmark' : undefined);
    if (!restoreDetailAction(dropRegion, 'bookAction', action, saved?.bookmarkId) && action === 'resume') {
      fromStart.focus({ preventScroll: true });
    }
  }
  return screen;
}
