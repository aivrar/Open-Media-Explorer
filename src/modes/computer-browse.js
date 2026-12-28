import { normalizeComputerFolderLayout } from '../lib/state.js';
import { mediaFiles } from '../lib/computer-dropped-files.js';
import { pickPictureFile, pickPlaylistFile } from '../lib/playlist-drop.js';
import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget, folderTarget, groupTarget, itemTarget } from '../lib/eq-computer-pins.js';
import { releaseEqControl } from '../lib/eq-quick-menu.js';
import { bindShuffleIndicator } from './computer-shuffle-indicator.js';
import { bindVideoResume } from './computer-video-resume.js';
import { computerArtSource } from '../lib/artwork.js';
import { listComputerBookExtras } from '../lib/computer-client.js';
import {
  addBookBookmark, listBookBookmarks, onBookBookmarksChange, removeBookBookmark, restoreBookBookmark,
} from '../lib/book-bookmarks.js';
import { onBookNotesChange, readBookNote } from '../lib/book-notes.js';
import { closeBookNotes, openBookNotes } from './book-notes.js';
import { openBookReader } from './book-reader.js';
import {
  audioLayout, booksOf, computerItemId, computerSearchHits, durationText, durationTooltip, entrySearch, episodeCode,
  episodeTitle, fileName, folderSearch, groupSearch, movieBadges, isAudioSnippet, movieCodec, movieCodecs,
  movieResolution, pluralCount, searchGroups, sizeText, sortBy, totalDurationText, totalLengthText,
} from '../lib/computer-catalog.js';
import { bookResumeInfo, COMPUTER_MISSING_TOOLTIP, COMPUTER_OFFLINE_TOOLTIP, isComputerShuffleScopeActive } from '../lib/computer-play.js';
import { onPartResumeChange } from '../lib/part-resume.js';
import {
  mountAlbumGrid, mountComputerCards, mountMusicHeroActions, computerCover, computerCoverToken, folderIcon,
  offlineBadge, onFolderSpaceDoubleClick, restoreDetailAction, tagDetailActions,
} from './computer-albums.js';
import { chapterIndexAt, createChapterTracker, normalizeChapters } from './computer-chapters.js';
import { AUDIO_COLUMNS, audioTableSort, computerTableSort, mountComputerTable, SONG_COLUMNS, trackColumns, videoColumns } from './computer-table.js';
import { isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';
import { mountFilmShowcase, showcaseMovie } from './computer-film-showcase.js';
import { computerFileStar, computerGroupStar } from './computer-star.js';
import { effectiveFolderYear, folderOrder, setFolderOrder, sortChildFolders } from '../lib/computer-folder-order.js';
import { attachCollectionDrag, reorderKeyedList } from '../lib/computer-selection.js';

const facts = (...parts) => parts.filter(Boolean).join(' \u00b7 ');
const songs = (count) => pluralCount(count, 'song');
const actionColumn = { name: 'Play', action: true };
const artistScope = (artist) => (artist ? { kind: 'artist', key: `artist:${artist.key}`, label: `Artist: ${artist.title}` } : null);
const folderScope = (folder) => (folder ? { kind: 'folder', key: `folder:${folder.key}`, label: `Folder: ${folder.title}` } : null);
const showScope = (show) => (show ? { kind: 'show', key: `show:${show.key}`, label: `Show: ${show.title}` } : null);

function syncShuffleButton(node, scope, activeTitle, inactiveTitle) {
  if (!node) return;
  const active = Boolean(scope) && isComputerShuffleScopeActive(scope);
  if (active) node.classList?.add?.('is-active');
  else node.classList?.remove?.('is-active');
  node.setAttribute('aria-pressed', String(active));
  node.title = active ? activeTitle : inactiveTitle;
}
const RENAME_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

let activeFolderRename = null;

function closeFolderRename({ restoreFocus = false } = {}) {
  const current = activeFolderRename;
  if (!current) return;
  activeFolderRename = null;
  current.cleanup();
  current.panel.remove();
  if (restoreFocus) current.anchor?.focus?.();
}

function openFolderRenamePopover(doc, anchor, folder, onRename, page) {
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

function element(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(doc, text, action, primary = false) {
  const node = element(doc, 'button', primary ? 'btn btn-primary' : 'btn', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function titled(node, title, error) {
  node.title = title;
  if (error) node.classList.add('has-error');
  return node;
}

function detailPage(host, item, onBack) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  if (typeof onBack === 'function') onFolderSpaceDoubleClick(page, onBack);
  page.setAttribute('aria-label', item.title);
  if (item.error) page.title = item.error;
  const header = element(doc, 'div', 'computer-detail-header');
  const back = button(doc, 'Back', onBack);
  header.append(back);
  page.append(header);
  host.append(page);
  return { page, header, back, focus: () => back.focus() };
}

function remember(list, item, index, part) {
  return { key: item.key, index, top: list.position?.() ?? list.viewport.scrollTop, part };
}

function update(list, rows, saved, { part, table = false, leading, sort, reuse = false } = {}) {
  const location = saved?.part === part ? saved : null;
  const restore = location && (location.key != null || location.anchorKey != null) ? location : null;
  if (table) list.update(rows, sort, location?.top, restore, leading);
  else list.update(rows, location?.top, restore, { reuse });
}

function describeBook(book) {
  const progress = bookResumeInfo(book)?.progress;
  return {
    subtitle: book.author, facts: totalLengthText(book), factsTooltip: durationTooltip(book),
    progress: progress > 0 ? progress : undefined,
  };
}

function describeBookGroup(group) {
  return {
    facts: facts(pluralCount(group.books.length, 'book'), totalLengthText(group)), factsTooltip: durationTooltip(group),
  };
}

const bookFileEntry = (book) => book.entries.length === 1 ? book.entries[0] : null;

// Music groups (artists, genres) also show when they hold a matching song.
const songGroupTypes = new Set(['artists', 'genres']);

/**
 * Cards for every group of one kind. `query` filters them in place
 * (updateQuery, no remount per keystroke): a matching name first, then, for
 * artists and genres, any group holding a song in `searchHits(query)`.
 */
export function mountGroupCards(host, type, entries, {
  open, loadImage, windowOptions, saved, empty, tileActions, query = '', searchHits, missing,
}) {
  const [label, detail, describe, poster] = {
    artists: ['Artists', 'artist', (item) => ({
      facts: facts(pluralCount(item.albums.length, 'album'), songs(item.entries.length)),
    })],
    genres: ['Genres', 'genre', (item) => ({ facts: songs(item.entries.length) })],
    shows: ['Shows', 'show', (item) => ({
      facts: facts(pluralCount(item.seasons.size, 'season'), pluralCount(item.entries.length, 'episode')),
    }), true],
    audiobooks: ['Audiobooks', 'book', describeBook],
    'book-authors': ['Authors', 'book-author', describeBookGroup],
    'book-genres': ['Genres', 'book-genre', describeBookGroup],
  }[type];
  let list = entries;
  function sameGroup(a, b) {
    if (a.key !== b.key || a.title !== b.title || a.artEntryId !== b.artEntryId
      || a.artError !== b.artError || a.error !== b.error) return false;
    if (type === 'audiobooks' && bookFileEntry(a) !== bookFileEntry(b)) return false;
    const da = describe(a);
    const db = describe(b);
    return da.subtitle === db.subtitle && da.facts === db.facts
      && da.factsTooltip === db.factsTooltip && da.progress === db.progress;
  }
  const cards = mountComputerCards(host, {
    label, describe, poster, width: poster ? 144 : undefined, height: poster ? 290 : undefined,
    onOpen: (item, index) => open(detail, item.key, remember(cards, item, index)),
    loadImage, windowOptions, missing, ...tileActions,
    eqTarget: {
      audiobooks: book => containerTarget('audiobooks', book),
      shows: show => containerTarget('videos', show),
      'book-authors': item => groupTarget('audiobooks', 'author', item),
      'book-genres': item => groupTarget('audiobooks', 'genre', item),
      artists: item => groupTarget('music', 'artist', item),
      genres: item => groupTarget('music', 'genre', item),
    }[type],
    shuffleScope: { artists: artistScope, shows: showScope }[type],
    groupStar: item => item.entries,
    fileEntry: type === 'audiobooks' ? bookFileEntry : undefined,
    sameItem: sameGroup,
  });
  const songHits = songGroupTypes.has(type) ? searchHits || null : null;
  const screen = {
    ...cards,
    updateQuery(text, location, opts) {
      const visible = searchGroups(list, text, songHits?.(text) || null);
      update(cards, visible, location, { reuse: opts?.reuse ?? true });
      screen.empty = visible.length ? '' : empty(label.toLowerCase());
    },
    updateData(nextEntries, text, location, opts) {
      list = nextEntries;
      screen.updateQuery(text, location, opts);
    },
  };
  screen.updateQuery(query, saved, { reuse: false });
  return screen;
}

// One author's or genre's audiobooks as cards. Opening a book keeps this
// page in the trail, so Back returns here.
export function mountBookGroupPage(host, group, {
  type, onBack, open, loadImage, windowOptions, saved, query, empty, missing, restorePageFocus,
}) {
  const doc = host.ownerDocument;
  const { page, header, back, focus } = detailPage(host, group, onBack);
  page.className += ' computer-book-group-page';
  const summary = describeBookGroup(group);
  const star = computerGroupStar(doc, group.entries, group.title);
  header.append(
    titled(element(doc, 'h2', 'computer-detail-title', group.title), group.title, group.error),
    titled(element(doc, 'span', 'computer-quiet', summary.facts), summary.factsTooltip),
    star.button,
  );
  computerEqControl(header, header, groupTarget('audiobooks', type === 'book-genre' ? 'genre' : 'author', group));
  tagDetailActions(header, 'heroAction', { back, star: star.button });
  const cards = mountComputerCards(page, {
    label: type === 'book-genre' ? 'Genre audiobooks' : 'Author audiobooks', describe: describeBook,
    onOpen: (book, index) => open('book', book.key, remember(cards, book, index)),
    groupStar: book => book.entries,
    loadImage, windowOptions, missing, fileEntry: bookFileEntry, eqTarget: book => containerTarget('audiobooks', book),
  });
  const screen = {
    ...cards, focus,
    location() {
      if (header.contains(doc.activeElement)) return { top: cards.position(), heroAction: doc.activeElement.dataset?.heroAction };
      return cards.focusedRow();
    },
    markFavorites() { star.sync(); cards.markFavorites(); },
    updateQuery(text, location) {
      const matches = groupSearch(text);
      const visible = matches ? group.books.filter(matches) : group.books;
      cards.viewport.hidden = !visible.length;
      update(cards, visible, location);
      screen.empty = visible.length ? '' : empty('audiobooks');
    },
    destroy() { cards.destroy(); page.remove(); },
  };
  screen.updateQuery(query, saved);
  if (restorePageFocus) restoreDetailAction(header, 'heroAction', saved?.heroAction);
  return screen;
}

export function mountGenres(host, entries, { open, currentId, technical, windowOptions, saved, empty }) {
  const columns = [
    { name: 'Genre', key: (entry) => entry.title, wrap: true },
    { name: 'Songs', key: (entry) => entry.entries.length, numeric: true, text: (entry) => songs(entry.entries.length) },
  ];
  let visible = entries;
  const sort = computerTableSort(columns, () => {
    visible = sort.apply(entries);
    update(table, visible, null, { table: true, sort: sort.choice });
  }, saved?.sort, { useRegistry: false });
  const table = mountComputerTable(host, {
    columns,
    onSort: sort.onSort,
    label: 'Genres', layout: 'genres', currentId, technical, windowOptions,
    eqTarget: item => groupTarget('music', 'genre', item),
    rowFor: (item, index) => ({
      key: item.key, entry: item, markPlaying: false, openOnClick: true,
      action: () => open('genre', item.key, remember(table, item, index)),
    }),
  });
  visible = sort.apply(entries);
  update(table, visible, saved, { table: true, sort: sort.choice });
  return { ...table, empty: entries.length ? '' : empty('genres') };
}

export function mountMusicCollection(host, item, albums, {
  restorePageFocus,
  type, onBack, open, play, loadImage, currentId, technical, windowOptions, saved, query, empty, offline, onOffline, missing, onMissing, fileView = 'list',
}) {
  const doc = host.ownerDocument;
  const { page, header, back, focus } = detailPage(host, item, onBack);
  const title = titled(element(doc, 'h2', 'computer-detail-title', item.title), item.title, item.error);
  header.append(title);
  const allSongs = item.songs || item.entries;
  const sort = audioTableSort(AUDIO_COLUMNS, () => screen.updateQuery(query), saved?.sort);
  const scope = type === 'artist' ? artistScope(item) : null;
  const star = computerGroupStar(doc, allSongs, type);
  let shuffleBtn;
  let playAll;
  const syncShuffle = () => syncShuffleButton(shuffleBtn, scope, `Shuffling ${item.title}`, `Shuffle ${item.title}`);
  if (type === 'artist') {
    page.classList.add('computer-artist-page');
    shuffleBtn = button(doc, 'Shuffle', () => play(entries, Math.floor(Math.random() * entries.length), { shuffle: true }, scope, shuffleBtn));
    shuffleBtn.classList.add('computer-shuffle-btn');
    syncShuffle();
    playAll = button(doc, 'Play all', () => play(entries, 0, undefined, scope, playAll), true);
    header.append(
      playAll,
      shuffleBtn,
    );
  }
  header.append(star.button);

  computerEqControl(header, header, groupTarget('music', type === 'genre' ? 'genre' : 'artist', item));
  const artist = type === 'artist';
  const compact = artist ? windowOptions?.win?.matchMedia?.('(height < 760px)') : undefined;
  let entries = allSongs;
  let table;
  const albumForTrack = new Map();
  if (type === 'artist') {
    for (const album of albums) {
      for (const track of album.tracks) albumForTrack.set(track, album);
    }
  }
  const grid = mountAlbumGrid(page, {
    loadImage, windowOptions, artist, compact, missing,
    onOpen: (album, index) => open('album', album.key, {
      ...remember(grid, album, index, 'albums'), songsTop: table?.viewport.scrollTop,
    }),
  });

  const useThumbnails = isThumbnailFileView(fileView);
  if (type === 'artist') {
    table = useThumbnails
      ? mountComputerFileGrid(page, {
        sortHost: header, sortBefore: playAll,
        label: 'Artist songs', viewMode: fileView, isVideo: false, currentId, technical, loadImage, windowOptions, offline, onOffline, missing, onMissing,
        sortColumns: sort.columns, allowDefaultSort: true, defaultSortLabel: 'Default order',
        onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
        onPlay: (index, _entry, options, target) => play(entries, index, options, scope, target),
      })
      : mountComputerTable(page, {
        columns: AUDIO_COLUMNS, onSort: sort.onSort, layout: 'songs', label: 'Artist songs', currentId, technical, windowOptions, offline, onOffline, missing, onMissing,
        onPlay: (index, _entry, options, target) => play(entries, index, options, scope, target),
      });
  }
  tagDetailActions(header, 'heroAction', { back, play: playAll, shuffle: shuffleBtn, star: star.button });
  const screen = {
    focus,
    sortChoice: () => sort.choice,
    updateQuery(text, location) {
      const matches = entrySearch(text);
      query = text;
      let visibleAlbums = albums;
      if (table) {
        const withMatches = new Set();
        entries = matches ? allSongs.filter((entry) => {
          if (!matches(entry)) return false;
          withMatches.add(albumForTrack.get(entry));
          return true;
        }) : allSongs;
        entries = sort.apply(entries);
        playAll.disabled = shuffleBtn.disabled = !entries.length;
        if (matches) visibleAlbums = albums.filter((album) => withMatches.has(album));
      } else if (matches) visibleAlbums = albums.filter((album) => album.tracks.some(matches));
      grid.viewport.hidden = !visibleAlbums.length;
      update(grid, visibleAlbums, {
        top: location?.albumsTop ?? location?.top, part: 'albums',
        ...(location?.part === 'albums' && location),
      }, { part: 'albums' });
      if (table) {
        // Size the albums first so the songs viewport has its final height.
        if (table.setHidden) table.setHidden(!entries.length);
        else table.viewport.hidden = !entries.length;
        update(table, entries, {
          top: location?.songsTop ?? location?.top, part: 'songs',
          ...(location?.part === 'songs' && location),
        }, { part: 'songs', table: true, sort: sort.choice });
      }
      screen.empty = visibleAlbums.length ? '' : empty(type === 'artist' ? 'songs' : 'albums');
    },
    location() {
      const positions = {
        heroAction: header.contains(doc.activeElement) ? doc.activeElement.dataset?.heroAction : undefined,
        albumsTop: grid.position(),
        songsTop: table?.viewport.scrollTop,
        songsAnchor: table?.captureAnchor?.() || null,
        sort: sort.choice,
      };
      const row = grid.focusedRow();
      if (row) return { ...positions, ...row, part: 'albums' };
      const song = table?.focusedRow();
      return song ? { ...positions, ...song, part: 'songs' } : positions;
    },
    markPlaying: table?.markPlaying,
    syncShuffle,
    markFavorites() { star.sync(); grid.markFavorites(); table?.markFavorites(); },
    destroy() { grid.destroy(); table?.destroy(); page.remove(); },
  };
  screen.updateQuery(query, saved);
  if (restorePageFocus) restoreDetailAction(header, 'heroAction', saved?.heroAction);
  return screen;
}

export function folderPlaybackEntries(folder, sort) {
  // Follow the tree's child-first display, including collapsed folders.
  const entries = [];
  const pending = [folder];
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (const entry of sort?.apply(node) ?? node) if (!isAudioSnippet(entry)) entries.push(entry);
    } else {
      pending.push(node.files);
      const children = sortChildFolders(node);
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
  }
  return entries;
}
const catalogFolderLists = new WeakMap();
function catalogFolderEntries(folder) {
  if (!catalogFolderLists.has(folder)) {
    catalogFolderLists.set(folder, folder.entries.slice(folder.start, folder.end).filter(entry => !isAudioSnippet(entry)));
  }
  return catalogFolderLists.get(folder);
}

const folderCount = (folder) => folder.trackCount || folder.end - folder.start;
const folderBooks = new WeakMap();
// Audiobook folders count books, not files: a ten-part book is one book.
function folderBooksFor(folder) {
  if (!folderBooks.has(folder)) folderBooks.set(folder, booksOf(folder.entries.slice(folder.start, folder.end)));
  return folderBooks.get(folder);
}
const folderBookCount = (folder) => folderBooksFor(folder).length;
function singleBookInFolder(folder) {
  if (!folder || folder.children.size > 0) return null;
  const books = folderBooksFor(folder);
  return books.length === 1 && books[0].entries.length > 0 ? books[0] : null;
}

function playFolderRow(play, entries, index, fallbackFolder = null, options, sort, target) {
  const entry = entries[index];
  const scope = fallbackFolder ? folderScope(fallbackFolder) : undefined;
  if (isAudioSnippet(entry)) return play([entry], 0, undefined, scope, target);
  const direct = entries.filter((file) => !isAudioSnippet(file));
  if (direct.length <= 1 && fallbackFolder && !sort?.choice) {
    const broader = sort ? folderPlaybackEntries(fallbackFolder) : catalogFolderEntries(fallbackFolder).slice();
    const broaderIndex = broader.indexOf(entry);
    if (broader.length > 1 && broaderIndex >= 0) return play(broader, broaderIndex, options, scope, target);
  }
  return play(direct, direct.indexOf(entry), options, scope, target);
}

// A folder on a drive that is not connected still asks: the app answers from its picture cache,
// and a 404 leaves the initials tile.
export function folderCoverSource(folder) {
  if (folder.start === folder.end) return '';
  return computerArtSource(folder.artEntryId, { folderDepth: JSON.parse(folder.key).length - 1 });
}

/**
 * The folders a Folders page lists with no search: a folder's subfolders,
 * or at the top the saved folders. A single saved folder shows its
 * subfolders instead, plus itself when it holds loose files.
 */
export function topFolders(tree, folder, { isVideo = false, docked = false } = {}) {
  if (folder) return [...folder.children.values()];
  const nonEmptyRoots = tree.roots.filter((root) => root.end > root.start);
  const onlyRoot = nonEmptyRoots.length === 1 ? nonEmptyRoots[0] : null;
  const unwrapRoot = onlyRoot && onlyRoot.children.size > 0
    && (onlyRoot.files.length === 0 || (!isVideo && docked));
  if (!unwrapRoot) return nonEmptyRoots;
  return [...onlyRoot.children.values(), ...(onlyRoot.files.length ? [onlyRoot] : [])];
}

/**
 * The folders a search shows, each once: first every folder at or below
 * `directories` whose title matches (tree order, so a deep "ATB" folder
 * surfaces), then the folders with a matching file directly inside them.
 * Opening one of those cards puts the matching file in the folder's list.
 */
export function searchFolders(directories, text, hits) {
  const named = folderSearch(text);
  if (!named) return directories;
  const names = [];
  const files = [];
  const pending = directories.filter(({ start, end }) => end > start).reverse();
  while (pending.length) {
    const node = pending.pop();
    if (named(node)) names.push(node);
    else if (hits?.folderHits(node) > 0 && (!node.children.size || node.files.some(hits.has))) files.push(node);
    const below = [...node.children.values()];
    for (let index = below.length - 1; index >= 0; index--) pending.push(below[index]);
  }
  return names.concat(files);
}

export { onFolderSpaceDoubleClick };

const FOLDER_LAYOUTS = [
  ['inline', 'Inline', 'Folders inline in grid', 'M0 1h3l1 1h3v5H0ZM9 2h6v5H9ZM0 9h7v5H0ZM9 9h6v5H9Z'],
  ['compact', 'Compact bar', 'Folders in compact bar', 'M0 1h15v3H0ZM0 6h15v1H0ZM0 9h15v1H0ZM0 12h15v1H0Z'],
  ['cards', 'Top cards', 'Folders as top cards', 'M0 1h4v6H0ZM5.5 1h4v6h-4ZM11 1h4v6h-4ZM0 9h15v1H0ZM0 12h15v1H0Z'],
];

export function mountFolderBrowser(host, tree, folder, {
  restorePageFocus,
  kind, query = '', open, onBack, goToFolder, play, currentId, technical, windowOptions, saved, empty, offline, onOffline, missing, onMissing, loadImage, tileActions,
  openBook, videoTitleSource, onRenameFolder, searchHits, fileView = 'list',
  folderLayout = 'inline', onFolderLayoutChange, appState, onNavigate, onAddToPlaylist,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  const isVideo = kind === 'videos';
  const isBooks = kind === 'audiobooks';
  const tableColumns = isVideo ? videoColumns(videoTitleSource) : isBooks ? SONG_COLUMNS : AUDIO_COLUMNS;
  const sort = isVideo
    ? computerTableSort(tableColumns, () => screen.updateQuery(query), saved?.sort, { video: true })
    : audioTableSort(tableColumns, () => screen.updateQuery(query), saved?.sort);
  const folderQueue = () => {
    // Video and audiobook folders keep catalog sequence until the user sorts them.
    if ((isVideo || isBooks) && !sort.choice) return catalogFolderEntries(currentFolder).slice();
    return sort.choice && query.trim()
      ? entries.filter((entry) => !isAudioSnippet(entry)) : folderPlaybackEntries(currentFolder, sort);
  };
  const noun = isVideo ? 'video' : isBooks ? 'book' : 'song';
  const countOf = isBooks ? folderBookCount : folderCount;
  let entries;
  let currentTree = tree;
  let currentFolder = folder;
  onFolderSpaceDoubleClick(page, (event) => {
    if (currentFolder) onBack?.(event);
  });
  let directories = topFolders(currentTree, currentFolder, { isVideo, docked: Boolean(tileActions) });
  let searchRoots = currentFolder ? directories : currentTree.roots;
  const hitsFor = searchHits || ((text) => computerSearchHits(currentTree.entries, text));
  const foldersMatching = (text) => searchFolders(searchRoots, text, hitsFor(text));
  let searchingFolders = false;
  let lastSearchingFolders = false;
  let layout = normalizeComputerFolderLayout(folderLayout);
  const useThumbnails = isThumbnailFileView(fileView);
  const effectiveFolderLayout = () => layout === 'inline' && !useThumbnails ? 'compact' : layout;
  let detailHeader;
  let layoutSwitch;
  let headerRename;

  function syncFolderRename(visible) {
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

  let back;
  let folderStar;
  let playFolder;
  let shuffleFolder;
  const syncShuffle = () => {
    if (!shuffleFolder || isBooks || !currentFolder) return;
    syncShuffleButton(shuffleFolder, folderScope(currentFolder), `Shuffling folder ${currentFolder.title}`, `Shuffle folder ${currentFolder.title}`);
  };
  if (currentFolder) {
    detailHeader = element(doc, 'div', 'computer-detail-header');
    back = button(doc, 'Back', onBack);
    const crumbs = element(doc, 'nav', 'computer-breadcrumbs');
    crumbs.setAttribute('aria-label', 'Folder path');
    const ancestors = [];
    for (let parent = currentFolder.parent; parent; parent = parent.parent) ancestors.unshift(parent);
    for (const part of [null, ...ancestors, currentFolder]) {
      if (part) crumbs.append(element(doc, 'span', 'computer-crumb-divider', '/'));
      const current = part === currentFolder;
      const name = part?.title || 'Folders';
      const crumb = current ? element(doc, 'span', 'computer-detail-title', name)
        : button(doc, name, () => goToFolder(part?.key));
      crumb.title = part?.path || name;
      if (current) {
        crumb.setAttribute('aria-current', 'location');
      } else crumb.dataset.heroAction = `crumb:${part?.key ?? ''}`;
      crumbs.append(crumb);
    }
    playFolder = button(doc, 'Play folder', () => play(
      folderQueue(), 0, kind === 'audiobooks' ? { resume: true } : undefined,
      isBooks ? undefined : folderScope(currentFolder), playFolder,
    ), true);
    shuffleFolder = button(doc, 'Shuffle', () => {
      if (isBooks) return;
      const list = folderQueue();
      if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, folderScope(currentFolder), shuffleFolder);
    });
    shuffleFolder.classList.add('computer-shuffle-btn');
    playFolder.disabled = shuffleFolder.disabled = !currentFolder.trackCount;
    // Audiobooks always play in order, so their folders have no Shuffle.
    shuffleFolder.hidden = isBooks;
    syncShuffle();
    folderStar = computerGroupStar(doc, catalogFolderEntries(currentFolder), currentFolder.title);
    detailHeader.append(back, crumbs);
    if (currentFolder.offline) detailHeader.append(offlineBadge(doc));
    if (!tileActions) {
      layoutSwitch = element(doc, 'div', 'computer-folder-layout-switch');
      layoutSwitch.setAttribute('role', 'group');
      layoutSwitch.setAttribute('aria-label', 'Subfolder layout');
      const svgNode = tag => doc.createElementNS?.('http://www.w3.org/2000/svg', tag) || doc.createElement(tag);
      for (const [mode, name, label, shape] of FOLDER_LAYOUTS) {
        const control = element(doc, 'button', 'computer-folder-layout-btn');
        control.type = 'button';
        control.dataset.folderLayout = mode;
        control.setAttribute('data-folder-layout', mode);
        control.dataset.heroAction = 'layout-' + mode;
        control.title = 'Folders: ' + name;
        control.setAttribute('aria-label', label);
        control.hidden = mode === 'inline' && !useThumbnails;
        const icon = svgNode('svg');
        icon.setAttribute('width', '15');
        icon.setAttribute('height', '15');
        icon.setAttribute('viewBox', '0 0 15 15');
        icon.setAttribute('aria-hidden', 'true');
        const path = svgNode('path');
        path.setAttribute('fill', 'currentColor');
        path.setAttribute('d', shape);
        icon.append(path);
        control.append(icon);
        let beforeClick;
        control.addEventListener('pointerdown', () => { beforeClick = screen.location(); });
        control.addEventListener('blur', () => { beforeClick = null; });
        control.addEventListener('click', () => {
          // List and Showcase use Compact without changing the saved grid preference.
          if (mode === effectiveFolderLayout()) return;
          screen.setFolderLayout(mode, beforeClick ?? screen.location());
          beforeClick = null;
          onFolderLayoutChange?.(layout);
        });
        layoutSwitch.append(control);
      }
      detailHeader.append(layoutSwitch);
    }
    detailHeader.append(playFolder, shuffleFolder, folderStar.button);
    computerEqControl(detailHeader, detailHeader, folderTarget(currentFolder));
    if (onRenameFolder) {
      headerRename = button(doc, 'Rename', (event) => {
        event.stopPropagation();
        openFolderRenamePopover(doc, headerRename, currentFolder, onRenameFolder, page);
      });
      headerRename.title = 'Set a custom display name for this folder';
      detailHeader.append(headerRename);
    }
    page.append(detailHeader);
  }
  host.append(page);

  const renameCardAction = onRenameFolder ? (at, ownerDoc) => {
    const btn = element(ownerDoc, 'button', 'computer-folder-rename');
    btn.type = 'button';
    btn.innerHTML = RENAME_ICON;
    const syncTitle = () => {
      const target = at.item;
      const label = `Rename ${target?.title || 'folder'}`;
      btn.setAttribute('aria-label', label);
      btn.title = 'Rename folder card (display name only)';
    };
    syncTitle();
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      openFolderRenamePopover(ownerDoc, btn, at.item.isFolder ? at.item.folder : at.item, onRenameFolder, page);
    });
    return btn;
  } : undefined;

  const sameFolder = (a, b) => a.key === b.key && a.title === b.title
    && a.offline === b.offline && a.error === b.error
    && a.artEntryId === b.artEntryId && (a.start === a.end) === (b.start === b.end)
    && countOf(a) === countOf(b)
    && (lastSearchingFolders === searchingFolders
      ? (!searchingFolders || a.parent?.path === b.parent?.path)
      : !a.parent?.path && !b.parent?.path);

  const describeFolder = directory => ({
    subtitle: searchingFolders ? directory.parent?.path : undefined,
    facts: directory.offline ? 'Not connected' : pluralCount(countOf(directory), noun),
  });

  function openDirectory(directory, index) {
    const origin = {
      part: 'folders', key: directory.key, index, filesTop: table.viewport.scrollTop,
      filesAnchor: showcase?.captureAnchor(),
      foldersTop: strip.hidden ? grid.position() : strip.scrollTop, sort: sort.choice,
      foldersScrollLeft: strip.scrollLeft,
    };
    const singleBook = isBooks && openBook ? singleBookInFolder(directory) : null;
    if (singleBook) return openBook(singleBook.entries[0], origin);
    return open('folder', directory.key, origin);
  }

  const grid = mountComputerCards(page, {
    label: 'Folders', loadImage, windowOptions, coverSource: folderCoverSource, overscan: 0,
    shuffleScope: folderScope,
    groupStar: catalogFolderEntries,
    eqTarget: folderTarget, cardAction: renameCardAction, sameItem: sameFolder,
    describe: describeFolder,
    onOpen: openDirectory,
    ...tileActions,
  });
  if (tileActions) {
    // Docked Music Folders: only the folder grid; typing filters it in place.
    const tiles = {
      ...grid,
      updateQuery(text, location, opts) {
        searchingFolders = Boolean(text.trim());
        const visible = searchingFolders ? foldersMatching(text) : directories;
        update(grid, visible, { ...location, top: location?.top ?? location?.foldersTop, part: 'folders' }, {
          part: 'folders', reuse: opts?.reuse ?? true,
        });
        lastSearchingFolders = searchingFolders;
        grid.viewport.hidden = !visible.length;
        syncFolderRename(visible);
        tiles.empty = visible.length ? '' : empty('folders');
      },
      updateData(nextTree, text, location, opts) {
        currentTree = nextTree;
        directories = topFolders(currentTree, folder, { isVideo, docked: true });
        searchRoots = folder ? directories : currentTree.roots;
        tiles.updateQuery(text, location, opts);
      },
      destroy() { closeFolderRename(); releaseEqControl(page); grid.destroy(); page.remove(); },
    };
    tiles.updateQuery(query, saved, { reuse: false });
    return tiles;
  }
  const stripShell = element(doc, 'div', 'computer-folder-strip-shell');
  const strip = element(doc, 'div', 'computer-folder-strip');
  strip.setAttribute('role', 'region');
  strip.setAttribute('aria-label', 'Subfolders');
  const stripWindow = windowOptions?.win || doc.defaultView || globalThis;
  const stripEvents = new AbortController();
  const prev = stripNav('prev', 'Scroll subfolders left', '\u2039', -1);
  const next = stripNav('next', 'Scroll subfolders right', '\u203a', 1);
  stripShell.append(prev, strip, next);
  page.append(stripShell);
  strip.addEventListener('scroll', syncStripNav, { signal: stripEvents.signal });
  strip.addEventListener('wheel', event => {
    if (event.defaultPrevented || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const limit = strip.scrollWidth - strip.clientWidth;
    if (limit <= 0) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
    const next = Math.min(limit, Math.max(0, strip.scrollLeft + event.deltaY * unit));
    if (next === strip.scrollLeft) return;
    event.preventDefault();
    strip.scrollLeft = next;
    syncStripNav();
  }, { passive: false, signal: stripEvents.signal });
  const stripObserver = stripWindow.ResizeObserver && new stripWindow.ResizeObserver(syncStripNav);
  stripObserver?.observe(strip);

  function stripNav(direction, label, icon, sign) {
    const nav = element(doc, 'button', 'computer-folder-strip-nav is-' + direction, icon);
    nav.type = 'button';
    nav.title = label;
    nav.setAttribute('aria-label', label);
    nav.addEventListener('click', () => {
      const left = sign * strip.clientWidth * 0.75;
      if (strip.scrollBy) {
        const reduce = stripWindow.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        strip.scrollBy({ left, behavior: reduce ? 'instant' : 'smooth' });
      } else {
        strip.scrollLeft += left;
      }
      syncStripNav();
    }, { signal: stripEvents.signal });
    return nav;
  }

  function syncStripNav() {
    const overflow = !strip.hidden && strip.scrollWidth > strip.clientWidth + 1;
    const canPrev = overflow && strip.scrollLeft > 1;
    const canNext = overflow && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
    // Disabling or hiding a focused button can immediately clear activeElement.
    const focused = doc.activeElement;
    prev.hidden = next.hidden = !overflow;
    prev.disabled = !canPrev;
    next.disabled = !canNext;
    if (focused === prev && !canPrev) {
      (canNext ? next : strip.querySelector?.('.computer-folder-chip'))?.focus({ preventScroll: true });
    } else if (focused === next && !canNext) {
      const last = strip.children[strip.children.length - 1];
      (canPrev ? prev : last?.querySelector?.('.computer-folder-chip'))?.focus({ preventScroll: true });
    }
  }

  const chips = new Map();
  let inlineFolders = [];

  function removeChip(key, entry) {
    stripObserver?.unobserve?.(entry.wrap);
    if (entry.renameBtn && activeFolderRename?.anchor === entry.renameBtn) closeFolderRename();
    entry.indicator.dispose();
    releaseEqControl(entry.wrap);
    entry.wrap.remove();
    chips.delete(key);
  }

  function createChip(directory) {
    const wrap = element(doc, 'div', 'computer-folder-chip-wrap');
    const chip = element(doc, 'button', 'computer-folder-chip');
    chip.type = 'button';
    chip.dataset.folderKey = directory.key;
    const title = element(doc, 'span', 'computer-folder-chip-title');
    const count = element(doc, 'span', 'computer-folder-chip-count');
    chip.append(folderIcon(doc, 14), title, count);
    const actions = element(doc, 'div', 'computer-folder-chip-actions');
    const star = computerGroupStar(doc, catalogFolderEntries(directory), directory.title);
    actions.append(star.button);
    const entry = { wrap, chip, title, count, star, item: directory };
    entry.eq = computerEqControl(wrap, actions, folderTarget(directory), 'card');
    entry.renameBtn = renameCardAction?.(entry, doc);
    if (entry.renameBtn) actions.append(entry.renameBtn);
    wrap.append(chip, actions);
    attachCollectionDrag(chip, () => entry.item);
    chip.addEventListener('click', () => openDirectory(entry.item, entry.index));
    entry.indicator = bindShuffleIndicator(chip, chip, folderScope, () => entry.item);
    chips.set(directory.key, entry);
    stripObserver?.observe(wrap);
    return entry;
  }

  function renderChips(folders, location) {
    const hide = !folders?.length;
    if (hide && !stripEvents.signal.aborted && stripShell.contains(doc.activeElement)) {
      if (back && !back.hidden) back.focus({ preventScroll: true });
      else if (!table.viewport.hidden) table.focus?.(0);
    }
    stripShell.hidden = strip.hidden = hide;
    const keys = new Set(folders?.map(directory => directory.key));
    let removedFocusIndex;
    for (const [key, entry] of chips) {
      if (keys.has(key)) continue;
      if (!hide && entry.wrap.contains(doc.activeElement)) removedFocusIndex = entry.index;
      removeChip(key, entry);
    }
    folders?.forEach((directory, index) => {
      const existing = chips.get(directory.key);
      const entry = existing || createChip(directory);
      const { wrap, chip, title, count, renameBtn } = entry;
      entry.index = index;
      if (existing) {
        entry.item = directory;
        entry.star.update(catalogFolderEntries(directory), directory.title);
        entry.eq(folderTarget(directory));
        entry.indicator.sync();
        renameBtn?.setAttribute('aria-label', 'Rename ' + directory.title);
      }
      chip.title = directory.error || directory.path || directory.title;
      if (title.textContent !== directory.title) title.textContent = directory.title;
      const facts = describeFolder(directory).facts;
      if (count.textContent !== facts) count.textContent = facts;
      const disconnected = Boolean(directory.offline);
      wrap.classList.toggle('is-offline', disconnected);
      count.classList.toggle('computer-offline-badge', disconnected);
      count.classList.toggle('is-compact', disconnected);
      count.title = disconnected ? COMPUTER_OFFLINE_TOOLTIP : '';
      const next = strip.children[index];
      if (next !== wrap) {
        const focused = wrap.contains(doc.activeElement) ? doc.activeElement : null;
        strip.insertBefore(wrap, next || null);
        focused?.focus({ preventScroll: true });
      }
    });
    if (location?.foldersTop != null) strip.scrollTop = location.foldersTop;
    if (location?.foldersScrollLeft != null) strip.scrollLeft = location.foldersScrollLeft;
    if (removedFocusIndex != null) restoreFolderFocus(folders[Math.min(removedFocusIndex, folders.length - 1)].key);
    syncStripNav();
  }

  function focusedChipKey() {
    if (strip.hidden || !strip.contains(doc.activeElement)) return null;
    for (const [key, { wrap }] of chips) {
      if (wrap.contains(doc.activeElement)) return key;
    }
    return null;
  }

  function restoreFolderFocus(key) {
    if (inlineFolders.length) {
      if (table.revealFolderKey(key)) table.focusFolderKey(key);
    } else if (!grid.viewport.hidden) {
      if (grid.revealTile(key)) grid.focusTile(key);
    } else {
      const entry = chips.get(key);
      if (!entry) return;
      entry.chip.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      if (!entry.wrap.contains(doc.activeElement)) entry.chip.focus({ preventScroll: true });
    }
  }

  const onFilePlay = (index, entry, options, target) => openBook && !isAudioSnippet(entries[index])
    ? openBook(entries[index], { ...screen.location(), key: entries[index].id, index, part: 'files' })
    : playFolderRow(play, entries, index, currentFolder, options, isVideo || isBooks ? (sort.choice ? sort : null) : sort, target);
  const showcase = isVideo && fileView === 'showcase' ? mountFilmShowcase(page, {
    embedded: true, play, loadImage, offline, missing, empty, appState, onNavigate, onAddToPlaylist,
  }) : null;
  const table = showcase || (useThumbnails
    ? mountComputerFileGrid(page, {
      sortHost: detailHeader || null, sortBefore: layoutSwitch || playFolder || null,
      label: folder?.title || 'Folder files',
      folderCoverSource, onOpenFolder: openDirectory, folderCardAction: renameCardAction,
      folderGroupStar: catalogFolderEntries, folderEqTarget: folderTarget, folderShuffleScope: folderScope,
      describeFolder, sameFolder,
      viewMode: fileView,
      isVideo,
      videoTitleSource,
      currentId,
      technical,
      loadImage,
      windowOptions,
      offline, onOffline, missing, onMissing,
      sortColumns: sort.columns,
      allowDefaultSort: true,
      defaultSortLabel: 'Default order',
      onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
      onPlay: onFilePlay,
    })
    : mountComputerTable(page, {
      columns: tableColumns,
      onSort: sort.onSort, layout: isVideo ? 'videos' : 'songs',
      label: folder?.title || 'Folder files', currentId, technical, windowOptions, inlineHeader: true, offline, onOffline, missing, onMissing,
      // An audiobook file opens its book page, with Resume and chapters.
      onPlay: onFilePlay,
    }));
  if (detailHeader) tagDetailActions(detailHeader, 'heroAction', {
    back, play: playFolder, shuffle: shuffleFolder, star: folderStar.button, rename: headerRename,
  });
  const screen = {
    get alphaList() {
      if (!grid.viewport.hidden) return grid;
      if (!inlineFolders.length) return null;
      return {
        viewport: table.viewport, listItems: () => inlineFolders,
        scrollToIndex: table.scrollToIndex, topIndex: table.topIndex,
      };
    },
    setFolderLayout(next, location = screen.location()) {
      const normalized = normalizeComputerFolderLayout(next);
      if (normalized === layout) return;
      layout = normalized;
      screen.updateQuery(query, location);
    },
    hasFiles: () => Boolean(entries?.length),
    sortChoice: () => sort.choice,
    focus: () => back ? back.focus() : (grid.viewport.hidden ? table : grid).focus(0),
    captureAnchor(preferredKey) {
      const chipKey = focusedChipKey() ?? (chips.has(preferredKey) ? preferredKey : null);
      const row = table.focusedRow();
      const folderKey = chipKey ?? grid.focusedRow()?.key ?? (row?.part === 'folders' ? row.key : null);
      const preferred = preferredKey != null && inlineFolders.some(folder => folder.key === preferredKey)
        ? 'folder:' + preferredKey : preferredKey;
      const filesAnchor = !table.viewport.hidden ? table.captureAnchor?.(preferred) : null;
      const anchor = grid.viewport.hidden ? filesAnchor : grid.captureAnchor(preferredKey);
      return {
        ...anchor, filesAnchor,
        ...(folderKey != null ? { part: 'folders', key: folderKey } : null),
      };
    },
    revealEntry: table.revealEntry,
    markPlaying: table.markPlaying,
    syncLookups: showcase?.syncLookups,
    syncShuffle() {
      syncShuffle();
      grid.syncShuffle();
      table.syncShuffle?.();
      for (const entry of chips.values()) entry.indicator.sync();
      syncStripNav();
    },
    markFavorites() {
      folderStar?.sync();
      for (const { star } of chips.values()) star.sync();
      grid.markFavorites();
      table.markFavorites();
      syncStripNav();
    },
    location() {
      const positions = {
        heroAction: detailHeader?.contains(doc.activeElement) ? doc.activeElement.dataset?.heroAction : undefined,
        foldersTop: strip.hidden ? grid.position() : strip.scrollTop,
        foldersScrollLeft: strip.scrollLeft,
        filesTop: table.viewport.scrollTop,
        filesAnchor: !table.viewport.hidden ? (table.captureAnchor?.() || null) : null,
        sort: sort.choice,
      };
      const row = grid.focusedRow();
      if (row) return { ...positions, ...row, part: 'folders' };
      const key = focusedChipKey();
      if (key != null) return { ...positions, part: 'folders', key };
      const file = table.focusedRow();
      return file ? { ...positions, part: 'files', ...file } : positions;
    },
    updateQuery(text, location, opts) {
      const hadFileFocus = currentFolder && (table.viewport.contains(doc.activeElement)
        || (restorePageFocus && location?.part === 'files'));
      const matches = entrySearch(text, { paths: true });
      const showcaseEntries = showcase && currentFolder ? catalogFolderEntries(currentFolder) : null;
      entries = showcaseEntries ?? currentFolder?.files ?? [];
      if (matches && showcaseEntries) {
        entries = entries.filter(matches);
      } else if (matches) {
        entries = [];
        const snippets = [];
        const all = currentFolder?.entries || currentTree.entries;
        const end = currentFolder?.end ?? all.length;
        for (let index = currentFolder?.start ?? 0; index < end; index++) {
          const entry = all[index];
          if (matches(entry)) (isAudioSnippet(entry) ? snippets : entries).push(entry);
        }
        entries = entries.concat(snippets);
      }
      query = text;
      if (sort) entries = sort.apply(entries);
      if (playFolder && shuffleFolder) {
        playFolder.disabled = shuffleFolder.disabled = sort?.choice && matches
          ? !entries.some((entry) => !isAudioSnippet(entry)) : !currentFolder.trackCount;
      }
      searchingFolders = Boolean(matches) && kind === 'music' && !currentFolder;
      const visible = searchingFolders ? foldersMatching(text) : matches && !showcaseEntries ? [] : directories;
      // A search with no hits still needs the folder strip and a clear empty state.
      const showFiles = Boolean(entries.length || showcaseEntries?.length);
      const mixed = Boolean(currentFolder && !searchingFolders && visible.length && showFiles);
      const effectiveLayout = effectiveFolderLayout();
      if (layoutSwitch) {
        layoutSwitch.hidden = !mixed;
        for (const control of layoutSwitch.children) {
          control.setAttribute('aria-pressed', String(control.dataset.folderLayout === effectiveLayout));
        }
      }
      const inline = mixed && effectiveLayout === 'inline';
      const compact = mixed && effectiveLayout === 'compact';
      const topCards = inline || compact ? [] : visible;
      grid.viewport.hidden = !topCards.length;
      if (!useThumbnails) table.viewport.hidden = !showFiles;
      const folderKey = location?.part === 'folders' ? location.key : null;
      const gridAnchor = !grid.viewport.hidden && location?.part !== 'files' ? location : null;
      update(grid, topCards, {
        top: location?.foldersTop ?? location?.top, part: 'folders',
        anchorKey: gridAnchor?.anchorKey, anchorOffset: gridAnchor?.anchorOffset, anchorExact: gridAnchor?.anchorExact,
      }, { part: 'folders', reuse: opts?.reuse ?? true });
      renderChips(compact ? visible : null, location);
      inlineFolders = inline ? visible : [];
      const fileAnchor = location?.filesAnchor ?? (location?.part === 'files'
        || (grid.viewport.hidden && location?.part !== 'folders') ? location : null);
      if (showcase) {
        const source = videoTitleSource?.();
        const movies = sortBy(entries.map(entry => showcaseMovie(entry, source)), movie => movie.title);
        showcase.update(movies, fileAnchor?.film || fileAnchor, { restoreFocus: restorePageFocus });
        // A view switch can carry a saved film as well as the focused row.
        // Rebuilding an existing Showcase has its own control focus rules.
        const fromRow = location?.part === 'files' && (!fileAnchor?.film || location.restorePageFocus);
        if (restorePageFocus && fromRow && location.key != null && showcase.location().key === location.key) {
          showcase.focus();
        }
      } else {
        // A recursive poster may have no row here. Never fall back to its carousel index.
        const missingFilm = fileAnchor?.film && !entries.some(entry => entry.id === fileAnchor.anchorKey);
        const anchor = missingFilm ? null : fileAnchor;
        update(table, entries, {
          top: location?.filesTop ?? location?.top, part: 'files',
          anchorKey: anchor?.anchorKey, anchorOffset: anchor?.anchorOffset, anchorExact: anchor?.anchorExact,
          ...(location?.part === 'files' && !missingFilm ? { key: location.key, index: location.index } : null),
        }, { part: 'files', table: true, sort: sort?.choice, leading: inlineFolders });
      }
      if (hadFileFocus && (table.viewport.hidden || (showcase && !showcase.captureAnchor()))) {
        if (compact) restoreFolderFocus(visible[0].key);
        else back.focus({ preventScroll: true });
      }
      // A different layout may have saved an unrelated pixel offset. Reveal
      // the actual folder after both virtual windows have finished drawing.
      if (folderKey != null) {
        const missing = restorePageFocus && location === saved && !visible.some(folder => folder.key === folderKey);
        const target = missing ? visible[0]?.key : folderKey;
        if (target != null) restoreFolderFocus(target);
        else back?.focus({ preventScroll: true });
      }
      syncFolderRename(visible);
      lastSearchingFolders = searchingFolders;
      screen.empty = grid.viewport.hidden && table.viewport.hidden ? empty(currentFolder || matches ? `${noun}s` : 'folders') : '';
    },
    updateData(nextTree, text, location, opts) {
      currentTree = nextTree;
      if (opts && 'folder' in opts) {
        currentFolder = opts.folder;
        if (currentFolder) folderStar?.update(catalogFolderEntries(currentFolder), currentFolder.title);
      }
      directories = topFolders(currentTree, currentFolder, { isVideo, docked: false });
      searchRoots = currentFolder ? directories : currentTree.roots;
      screen.updateQuery(text, location, opts);
    },
    destroy() {
      stripEvents.abort();
      stripObserver?.disconnect();
      closeFolderRename();
      renderChips(null);
      releaseEqControl(page);
      grid.destroy();
      table.destroy();
      page.remove();
    },
  };
  screen.updateQuery(query, saved, { reuse: false });
  if (restorePageFocus && detailHeader) restoreDetailAction(detailHeader, 'heroAction', saved?.heroAction);
  return screen;
}

function musicSongsPage(host, item, { loadImage, heroCover, coverSource, actions, count, eqTarget }) {
  const doc = host.ownerDocument;
  const page = element(doc, 'div', 'computer-album-page');
  const hero = element(doc, 'div', 'computer-album-hero');
  const cover = heroCover ?? computerCover(doc, item, { priority: 30, loadImage, coverSource });
  cover.update(item);
  const { tile } = cover;
  const heading = titled(element(doc, 'h2', 'computer-detail-title', item.title), item.path || item.title, item.error);
  const details = element(doc, 'div', 'computer-album-details');
  details.append(heading, item.offline ? offlineBadge(doc) : element(doc, 'div', 'computer-quiet', count));
  const controls = element(doc, 'div', 'computer-album-actions');
  const heroActions = mountMusicHeroActions(hero, controls, eqTarget, actions);
  details.append(controls);
  hero.append(tile, details);
  page.append(hero);
  host.append(page);
  return { page, cover, heroActions };
}

export function mountGroupedSongs(host, type, item, albums, {
  loadImage, heroCover, play, currentId, technical, windowOptions, offline, onOffline, missing, onMissing, saved,
}) {
  const artist = type === 'artist';
  const original = artist ? item.songs : albums.flatMap((album) => album.tracks);
  let entries = original;
  const scope = artist ? artistScope(item) : null;
  const doc = host.ownerDocument;
  const star = computerGroupStar(doc, entries, type);
  const playAll = artist ? button(doc, 'Play all', event => play(entries, 0, undefined, scope, event.currentTarget), true) : null;
  const shuffleBtn = artist
    ? button(doc, 'Shuffle', () => play(entries, Math.floor(Math.random() * entries.length), { shuffle: true }, scope, shuffleBtn))
    : null;
  shuffleBtn?.classList.add('computer-shuffle-btn');
  const syncShuffle = () => syncShuffleButton(shuffleBtn, scope, `Shuffling ${item.title}`, `Shuffle ${item.title}`);
  syncShuffle();
  const { page, cover, heroActions } = musicSongsPage(host, { ...item, artEntryId: item.artEntryId || albums?.[0]?.artEntryId }, {
    loadImage, heroCover, count: songs(entries.length),
    eqTarget: groupTarget('music', artist ? 'artist' : 'genre', item),
    actions: { play: playAll, shuffle: shuffleBtn, star: star.button },
  });
  const columns = trackColumns({ format: 'Mixed' });
  if (artist) columns.splice(2, 0, { ...SONG_COLUMNS[2], wrap: false });
  const sort = audioTableSort(columns, () => paint(), saved?.sort);
  const table = mountComputerTable(page, {
    columns, label: artist ? 'Artist songs' : 'Genre songs', layout: 'panel-songs',
    currentId, technical, windowOptions, offline, onOffline, missing, onMissing, structured: !artist,
    onPlay: (index, _entry, options, target) => play(entries, index, options, scope, target),
    onSort: sort.onSort,
  });
  function paint(location) {
    entries = !artist && sort.grouped ? original : sort.apply(original);
    const rows = [];
    if (!artist && sort.grouped) {
      let index = 0;
      for (const album of albums) {
        rows.push({ heading: album.title });
        for (const entry of album.tracks) rows.push({ entry, index: index++ });
      }
    } else if (!artist) entries.forEach((entry, index) => rows.push({ entry, index }));
    update(table, artist ? entries : rows, location, { table: true, sort: sort.choice });
  }
  paint(saved);
  return {
    ...table,
    sortChoice: () => sort.choice,
    syncShuffle,
    markFavorites() { star?.sync(); table.markFavorites(); },
    heroActions,
    cover,
    destroy({ keepCover } = {}) {
      if (!keepCover) cover.dispose?.();
      table.destroy();
      page.remove();
    },
  };
}

export function mountFolderSongs(host, folder, {
  loadImage, heroCover, play, currentId, technical, windowOptions, offline, onOffline, missing, onMissing, saved, openFolder,
  treeExpanded = null, onTreeChange,
}) {
  // Inline tree for the docked folder list. Video and audiobook folders stay
  // on the card browser (mountFolderBrowser) and do not use these rows.
  const scope = folderScope(folder);
  let entries = folder.files;
  const columns = trackColumns({ format: 'Mixed' });
  const sort = audioTableSort(columns, () => paint(list.viewport.scrollTop), saved?.sort);
  const playFolder = button(host.ownerDocument, 'Play folder', () => play(folderPlaybackEntries(folder, sort), 0, undefined, scope, playFolder), true);
  const shuffleFolder = button(host.ownerDocument, 'Shuffle', () => {
    const list = folderPlaybackEntries(folder, sort);
    if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, scope, shuffleFolder);
  });
  shuffleFolder.classList.add('computer-shuffle-btn');
  playFolder.disabled = shuffleFolder.disabled = !folder.trackCount;
  const syncShuffle = () => syncShuffleButton(shuffleFolder, scope, `Shuffling folder ${folder.title}`, `Shuffle folder ${folder.title}`);
  syncShuffle();
  const star = computerGroupStar(host.ownerDocument, catalogFolderEntries(folder), folder.title);
  const { page, cover, heroActions } = musicSongsPage(host, folder, {
    loadImage, heroCover, coverSource: folderCoverSource, actions: { play: playFolder, shuffle: shuffleFolder, star: star.button },
    eqTarget: folderTarget(folder),
    count: songs(folderCount(folder)),
  });
  const doc = host.ownerDocument;
  const controls = new Map();
  const reorderStatus = element(doc, 'span', 'sr-only');
  reorderStatus.setAttribute('role', 'status');
  reorderStatus.setAttribute('aria-live', 'polite');
  reorderStatus.setAttribute('aria-atomic', 'true');
  let announcementTimer;
  let hintTimer;

  function clearReorderHint() {
    clearTimeout(announcementTimer);
    clearTimeout(hintTimer);
    controls.get('custom')?.classList.remove('is-reorder-hint');
    reorderStatus.textContent = '';
  }

  function notifyReorderBlocked(parent) {
    const custom = controls.get('custom');
    if (!custom) return;
    clearReorderHint();
    if (parent === folder) {
      void custom.offsetWidth; // Restart both pulses even during an earlier hint.
      custom.classList.add('is-reorder-hint');
    }
    // Let the live region become empty before posting the same message again.
    announcementTimer = setTimeout(() => {
      reorderStatus.textContent = parent === folder ? 'Switch to Custom to reorder folders.'
        : `Open ${parent.title} and switch to Custom to reorder its subfolders.`;
    }, 50);
    hintTimer = setTimeout(clearReorderHint, 1200);
  }

  if (folder.children.size) {
    const group = element(doc, 'div', 'computer-folder-sort');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Sort subfolders');
    for (const [mode, label] of [['alpha', 'A\u2013Z'], ['year', 'Year'], ['custom', 'Custom']]) {
      const control = button(doc, label, () => {
        const { sort, yearDir } = folderOrder(folder.key);
        const flip = mode === 'year' && sort === 'year';
        setFolderOrder(folder.key, { sort: mode, yearDir: flip ? (yearDir === 'asc' ? 'desc' : 'asc') : yearDir });
        paint(0);
      });
      control.title = mode === 'custom' ? 'Drag sibling folders or use Alt+Up or Alt+Down to reorder'
        : 'Sort subfolders alphabetically';
      controls.set(mode, control);
      control.dataset.heroAction = `sort-${mode}`;
      heroActions[control.dataset.heroAction] = control;
      group.append(control);
    }
    group.append(reorderStatus);
    page.append(group);
  }

  function syncControls() {
    const { sort, yearDir } = folderOrder(folder.key);
    if (sort === 'custom' && controls.get('custom')?.getAttribute('aria-pressed') === 'false') clearReorderHint();
    for (const [mode, control] of controls) {
      control.setAttribute('aria-pressed', String(sort === mode));
      if (mode !== 'year') continue;
      const ascending = yearDir === 'asc';
      control.textContent = sort === mode ? (ascending ? 'Year \u2191' : 'Year \u2193') : 'Year';
      const direction = ascending ? 'oldest first' : 'newest first';
      control.title = 'Sort by year, ' + direction + (sort === mode ? '. Click to reverse' : '');
      control.setAttribute('aria-label', 'Year, ' + direction);
    }
  }

  function moveFolder(child, sibling, after) {
    const parent = child.parent;
    if (!parent || sibling?.parent !== parent || child === sibling) return;
    if (folderOrder(parent.key, { refresh: true }).sort !== 'custom') return notifyReorderBlocked(parent);
    const rows = sortChildFolders(parent);
    const at = rows.indexOf(sibling);
    if (at < 0 || !rows.includes(child)) return;
    const moved = reorderKeyedList(rows, row => row.key, [child.key], at + Number(after));
    if (!moved.changed) return;
    if (!setFolderOrder(parent.key, { order: moved.items.map(row => row.key) }, { requiredSort: 'custom' })) {
      if (folderOrder(parent.key).sort !== 'custom') notifyReorderBlocked(parent);
      return;
    }
    paint(list.viewport.scrollTop, child.key, true);
  }

  const list = mountComputerTable(page, {
    columns, onSort: sort.onSort, label: 'Folder songs', layout: 'panel-songs', tree: true,
    folderEntries: catalogFolderEntries, folderScope, moveFolder,
    changeYear(child, year) {
      setFolderOrder(child.key, { year });
      paint(list.viewport.scrollTop, child.key, true);
    },
    currentId, technical, windowOptions, inlineHeader: true, offline, onOffline, missing, onMissing,
    onPlay: (index, entry, options, target) => playFolderRow(play, entries, index, folder, options, sort, target),
  });
  const expanded = new Set();
  let manualTreeOverride = saved?.manualTreeOverride === true;
  function eachDescendant(visit) {
    const pending = [...(folder.children?.values?.() || [])];
    const seen = new Set([folder.key]);
    while (pending.length) {
      const node = pending.pop();
      if (seen.has(node.key)) continue;
      seen.add(node.key);
      visit(node);
      for (const child of node.children?.values?.() || []) pending.push(child);
    }
  }
  if (treeExpanded === 'all') eachDescendant((node) => expanded.add(node.key));
  else if (Array.isArray(treeExpanded)) {
    for (const key of treeExpanded) if (key != null) expanded.add(key);
  }

  function treeRows() {
    syncControls();
    const rows = [];
    const seen = new Set([folder.key]);
    const frame = (node, depth) => {
      const siblings = sortChildFolders(node);
      return { node, depth, siblings, mode: folderOrder(node.key).sort, index: 0 };
    };
    const stack = [frame(folder, 0)];
    while (stack.length) {
      const level = stack.at(-1);
      const { node, depth, siblings, mode, index: at } = level;
      const child = siblings[level.index++];
      if (!child) {
        stack.pop();
        if (node !== folder) {
          const files = sort.apply(node.files);
          files.forEach((entry, index) => rows.push({
            entry, index, depth, key: entry.id,
            action: (options, target) => playFolderRow(play, files, index, node, options, sort, target),
          }));
        }
        continue;
      }
      if (seen.has(child.key)) continue;
      seen.add(child.key);
      const index = rows.length;
      rows.push({
        key: child.key, folder: child, depth, expanded: expanded.has(child.key),
        year: effectiveFolderYear(child), mode, previous: siblings[at - 1], next: siblings[at + 1],
        facts: child.offline ? 'Not connected' : songs(folderCount(child)),
        action: () => openFolder?.(child, { key: child.key, index, top: list.viewport.scrollTop || 0 }),
        onToggle: () => toggleFolder(child.key),
      });
      if (expanded.has(child.key)) stack.push(frame(child, depth + 1));
    }
    return rows;
  }

  function paint(top, refocusKey, follow = false) {
    // No part on purpose: mountFolderSongs matches a saved place that also has
    // no part, which is how Back restores a short list a few pixels down.
    entries = sort.apply(folder.files);
    const place = { top: Number(top) || 0 };
    update(list, entries, place, { table: true, leading: treeRows(), sort: sort.choice });
    if (follow) list.revealFolder(refocusKey);
    onTreeChange?.();
    if (refocusKey == null) return;
    const stack = [...(list.viewport?.children || [])];
    while (stack.length) {
      const node = stack.pop();
      const names = typeof node?.className === 'string' ? node.className.split(' ') : [];
      if (names.includes('computer-folder-toggle') && (node.dataset?.folderKey === refocusKey
        || node.getAttribute?.('data-folder-key') === refocusKey)) {
        node.focus?.({ preventScroll: true });
        return;
      }
      if (node?.children?.length) stack.push(...node.children);
    }
  }

  function toggleFolder(key) {
    const collapsed = expanded.delete(key);
    if (!collapsed) expanded.add(key);
    manualTreeOverride = collapsed || !allExpanded();
    paint(list.viewport.scrollTop || 0, key);
  }

  function allExpanded() {
    let count = 0;
    let open = true;
    eachDescendant((node) => {
      count += 1;
      if (!expanded.has(node.key)) open = false;
    });
    return count > 0 && open;
  }

  function expandAll() {
    manualTreeOverride = false;
    let changed = false;
    eachDescendant((node) => {
      if (expanded.has(node.key)) return;
      expanded.add(node.key);
      changed = true;
    });
    if (changed) paint(list.viewport.scrollTop || 0);
    else onTreeChange?.();
  }

  function collapseAll() {
    manualTreeOverride = true;
    if (!expanded.size) {
      onTreeChange?.();
      return;
    }
    expanded.clear();
    paint(list.viewport.scrollTop || 0);
  }

  entries = sort.apply(folder.files);
  update(list, entries, saved, { table: true, leading: treeRows(), sort: sort.choice });
  return {
    ...list,
    sortChoice: () => sort.choice,
    syncShuffle,
    markFavorites() { star.sync(); list.markFavorites(); },
    heroActions,
    hasSubfolders: () => (folder.children?.size || 0) > 0,
    allExpanded,
    expandAll,
    collapseAll,
    expandedKeys: () => [...expanded],
    hasManualTreeOverride: () => manualTreeOverride,
    cover,
    destroy({ keepCover } = {}) {
      clearReorderHint();
      controls.clear();
      releaseEqControl(page);
      if (!keepCover) cover.dispose?.();
      list.destroy();
      page.remove();
    },
  };
}

export function mountShowPage(host, show, {
  restorePageFocus,
  onBack, play, loadImage, currentId, technical, windowOptions, saved, query, empty, offline, onOffline, missing, onMissing, videoTitleSource, fileView = 'list',
}) {
  const doc = host.ownerDocument;
  const { page, header, back, focus } = detailPage(host, show, onBack);
  const scope = showScope(show);
  const star = computerGroupStar(doc, show.entries, 'show');
  const playAllBtn = button(doc, 'Play all', () => play(show.entries, 0, undefined, scope, playAllBtn), true);
  const shuffleBtn = button(doc, 'Shuffle', () => play(show.entries, Math.floor(Math.random() * show.entries.length), { shuffle: true }, scope, shuffleBtn));
  shuffleBtn.classList.add('computer-shuffle-btn');
  const syncShuffle = () => syncShuffleButton(shuffleBtn, scope, `Shuffling ${show.title}`, `Shuffle ${show.title}`);
  syncShuffle();
  header.append(titled(element(doc, 'h2', 'computer-detail-title', show.title), show.title, show.error));
  if (show.entries.length && show.entries.every(entry => offline?.(entry))) header.append(offlineBadge(doc));
  header.append(playAllBtn, shuffleBtn, star.button);
  computerEqControl(header, header, containerTarget('videos', show));

  const showColumns = [
    {
      name: 'Episode', key: episodeCode, numeric: true,
      sortKey: (entry) => (entry.season ?? 9999) * 100000 + (entry.episode ?? 9999),
      text: episodeCode,
    },
    { name: 'Title', key: (entry) => episodeTitle(entry, { titleSource: videoTitleSource?.() }), wrap: true, empty: '' },
    { name: 'Length', key: (entry) => entry.duration, numeric: true, text: totalLengthText, tooltip: durationTooltip },
    actionColumn,
  ];
  let showQuery = query;
  let visibleEpisodes = show.entries;
  const sort = computerTableSort(showColumns, () => screen.updateQuery(showQuery), saved?.sort, {
    video: true, getEntry: (row) => row.entry,
  });
  const useThumbnails = isThumbnailFileView(fileView);
  const table = useThumbnails
    ? mountComputerFileGrid(page, {
      sortHost: header, sortBefore: playAllBtn,
      label: 'Show episodes', viewMode: fileView, isVideo: true, episodes: true, videoTitleSource,
      currentId, technical, loadImage, windowOptions, offline, onOffline, missing, onMissing,
      sortColumns: sort.columns, allowDefaultSort: true, defaultSortLabel: 'Episode order',
      onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
      onPlay: (_index, entry, options, target) => {
        const list = sort.choice ? visibleEpisodes : show.entries;
        const at = list.indexOf(entry);
        return play(list, at >= 0 ? at : 0, options, scope, target);
      },
    })
    : mountComputerTable(page, {
      columns: showColumns,
      onSort: sort.onSort,
      label: 'Show episodes', layout: 'episodes', currentId, technical, windowOptions, structured: true, offline, onOffline, missing, onMissing,
      rowFor: (row) => row.heading ? row : {
        ...row,
        action: (options, target) => {
          const list = sort.choice ? visibleEpisodes : show.entries;
          const at = sort.choice ? list.indexOf(row.entry) : row.index;
          return play(list, at >= 0 ? at : 0, options, scope, target);
        },
      },
    });
  tagDetailActions(header, 'showAction', { back, play: playAllBtn, shuffle: shuffleBtn, star: star.button });
  const screen = {
    ...table, focus, syncShuffle,
    sortChoice: () => sort.choice,
    location() {
      const row = table.focusedRow?.();
      const showAction = header.contains(doc.activeElement) ? doc.activeElement.dataset?.showAction : undefined;
      return { top: table.position?.() ?? table.viewport.scrollTop, sort: sort.choice, showAction, ...(row || null) };
    },
    updateQuery(text, location) {
      showQuery = text;
      const matches = entrySearch(text);
      const grouped = !useThumbnails && (!sort.choice || (sort.columns[sort.choice.column] === showColumns[0] && !sort.choice.descending));
      const rows = [];
      if (grouped) {
        visibleEpisodes = show.entries;
        for (const { heading, episodes } of show.rows) {
          let needsHeading = true;
          for (const episode of episodes) {
            if (matches && !matches(episode.entry)) continue;
            if (needsHeading) rows.push({ heading });
            needsHeading = false;
            rows.push(episode);
          }
        }
      } else {
        const flat = [];
        for (const { episodes } of show.rows) {
          for (const episode of episodes) {
            if (!matches || matches(episode.entry)) flat.push(episode);
          }
        }
        const sorted = sort.apply(flat);
        visibleEpisodes = sorted.map((episode) => episode.entry);
        rows.push(...sorted);
      }
      update(table, rows, location, { table: true, sort: sort.choice });
      if (table.setHidden) table.setHidden(!rows.length);
      else table.viewport.hidden = !rows.length;
      screen.empty = rows.length ? '' : empty('episodes');
    },
    markFavorites() { star.sync(); table.markFavorites(); },
    destroy() { table.destroy(); page.remove(); },
  };
  screen.updateQuery(query, saved);
  if (restorePageFocus) restoreDetailAction(header, 'showAction', saved?.showAction);
  return screen;
}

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

export function mountMovies(host, { play, loadImage, windowOptions, technical, empty, onBack, onNavigate, offline, missing, overview, onAddToPlaylist }) {
  const doc = host.ownerDocument;
  const split = element(doc, 'div', 'computer-movies');
  const side = element(doc, 'aside', 'computer-movie-side');
  side.setAttribute('aria-label', 'Movie details');
  let selected;
  let origin;
  let details;
  let overviewData;
  let detailsArtToken = '';
  let movies = [];
  const detailsCoverToken = (movie, data) => (movie
    ? computerCoverToken(movie, { large: true })
    : (data?.recent || []).map((entry) => computerCoverToken(entry)).join('|'));
  const cards = mountComputerCards(split, {
    label: 'Movies', poster: true, width: 144, height: 310, loadImage, windowOptions, offline, missing,
    describe: (movie) => ({
      subtitle: facts(movie.entry.year, totalLengthText(movie.entry)),
      subtitleTooltip: durationTooltip(movie.entry),
      badges: [...movieBadges(movie.entry), technical() && movieCodecs(movie.entry)].filter(Boolean),
    }),
    selected: (movie) => movie.key === selected?.key,
    fileEntry: (movie) => movie.entry,
    eqTarget: movie => itemTarget(movie.entry, movie.title),
    sameItem: (a, b) => a.entry === b.entry && a.title === b.title,
    onOpen(movie, index) {
      if (selected?.key === movie.key) return;
      onNavigate?.();
      origin = remember(cards, movie, index);
      selected = movie;
      drawDetails();
    },
    onPlay: (movie, options = { startAt: 0 }, target) => play([movie.entry], 0, options, undefined, target),
  });
  split.append(side);
  host.append(split);

  function drawDetails(keepCover = false) {
    const cover = keepCover ? details?.cover : undefined;
    details?.dispose({ keepCover: Boolean(cover) });
    side.replaceChildren();
    side.scrollTop = 0;
    split.classList.toggle('has-details', Boolean(selected));
    cards.markSelection();
    detailsArtToken = detailsCoverToken(selected, overviewData);
    details = selected ? movieDetails(side, selected, { loadImage, cover, close: onBack, play, offline, missing, onAddToPlaylist })
      : movieOverview(side, overviewData, { loadImage, pick, play, missing });
  }

  // A movie picked from the overview opens like a picked poster.
  function pick(movie) {
    onNavigate?.();
    origin = { key: movie.key, fromOverview: true };
    selected = movie;
    drawDetails();
    details?.back?.focus({ preventScroll: true });
  }

  function close() {
    if (!selected) return false;
    onNavigate?.();
    selected = null;
    drawDetails();
    if (origin?.fromOverview) {
      (details.recentCards.get(origin.key) || cards.viewport).focus({ preventScroll: true });
    } else if (origin) {
      const index = movies.findIndex((movie) => movie.key === origin.key);
      cards.update(movies, origin.top, { ...origin, index });
    }
    return true;
  }

  function focusedMovieAction() {
    if (!selected || !side.contains(doc.activeElement)) return;
    return doc.activeElement.dataset?.movieAction;
  }

  return {
    ...cards, close, hasDetails: () => Boolean(selected),
    location: () => ({
      top: cards.position(),
      ...(cards.captureAnchor?.() || {}),
      selected: selected?.key,
      movieAction: focusedMovieAction(),
      origin,
      sideTop: side.scrollTop,
    }),
    update(next, top, saved, { reuse = false, force = false, restoreFocus = false } = {}) {
      movies = next;
      if (saved?.selected) origin = saved.origin;
      const data = overview?.();
      const overviewChanged = data !== overviewData;
      overviewData = data;
      const prevSelectedKey = selected?.key ?? saved?.selected;
      const selectedKey = saved?.selected ?? selected?.key;
      const movie = movies.find(({ key }) => key === selectedKey)
        ?? (origin?.fromOverview ? data?.recent.find(({ key }) => key === selectedKey) : undefined);
      if (prevSelectedKey && prevSelectedKey !== movie?.key) onNavigate?.();
      let action = restoreFocus && movie && movie.key === saved?.selected ? saved.movieAction : undefined;
      // A live refresh (a scan, or a played file's new length) keeps the row
      // the user is looking at in place, even when movies arrive above it.
      const liveAnchor = !saved && top == null && movies.length ? cards.captureAnchor?.(selected?.key) : null;
      const artStale = detailsCoverToken(movie, overviewData) !== detailsArtToken;
      const same = !force && !artStale && movie && selected && movie.key === selected.key && movie.entry === selected.entry
        && movie.title === selected.title && side.children.length;
      if (same) selected = movie;
      else if (force || artStale || movie !== selected || (!movie && overviewChanged) || !side.children.length) {
        const focusedRecent = details?.recentCards && [...details.recentCards].find(([, card]) => card === doc.activeElement)?.[0];
        const focus = side.contains(doc.activeElement);
        const sameMovie = movie != null && movie.key === selected?.key;
        if (sameMovie) action ??= focusedMovieAction();
        const keepCover = sameMovie && movie.title === selected.title;
        const sideTop = side.scrollTop;
        selected = movie;
        drawDetails(keepCover);
        if (sameMovie) side.scrollTop = sideTop;
        if (focus && !action) (details.back || details.recentCards?.get(focusedRecent) || cards.viewport).focus({ preventScroll: true });
      }
      if (saved?.sideTop != null) side.scrollTop = saved.sideTop;
      split.classList.toggle('is-empty', !movies.length);
      cards.update(
        next,
        top,
        saved?.anchorKey != null
          ? { anchorKey: saved.anchorKey, anchorOffset: saved.anchorOffset, anchorExact: saved.anchorExact }
          : liveAnchor,
        { reuse },
      );
      if (action && !restoreDetailAction(side, 'movieAction', action)) details.start.focus({ preventScroll: true });
      this.empty = movies.length ? '' : empty('movies');
    },
    destroy() { details?.dispose(); cards.destroy(); split.remove(); },
  };
}

// The Movies rail with nothing picked: count, total running time and the
// most recently added movies, each opening its details.
function movieOverview(host, data, { loadImage, pick, play, missing }) {
  const doc = host.ownerDocument;
  const page = element(doc, 'div', 'computer-rail-overview');
  page.append(element(doc, 'h2', 'computer-rail-title', 'Your movies'));
  const stats = element(doc, 'ul', 'computer-rail-stats');
  for (const line of [...(data?.counts || []), data?.length].filter(Boolean)) stats.append(element(doc, 'li', '', line));
  page.append(stats);
  const disposers = [];
  const recentCards = new Map();
  const recent = data?.recent || [];
  if (recent.length) {
    const list = element(doc, 'ul', 'computer-rail-recent');
    for (const movie of recent) {
      const entry = element(doc, 'li');
      const card = element(doc, 'button', 'computer-rail-card');
      card.type = 'button';
      const gone = missing?.(movie.entry);
      card.classList.toggle('has-error', Boolean(gone));
      card.title = gone ? COMPUTER_MISSING_TOOLTIP : movie.title;
      recentCards.set(movie.key, card);
      card.addEventListener('click', () => pick(movie));
      const { tile, dispose } = computerCover(doc, movie, { loadImage, poster: true, priority: 20 });
      if (dispose) disposers.push(dispose);
      card.append(tile, element(doc, 'span', 'computer-rail-card-title', movie.title),
        element(doc, 'span', 'computer-rail-card-artist', facts(movie.entry.year, totalLengthText(movie.entry))));
      if (!gone) attachCollectionDrag(card, () => movie);
      entry.append(card);
      computerEqControl(entry, entry, itemTarget(movie.entry, movie.title), 'card');
      const release = bindVideoResume(entry, movie.entry, (options, target) => play([movie.entry], 0, options, undefined, target), { focus: card });
      if (release) disposers.push(release);
      list.append(entry);
    }
    page.append(element(doc, 'h3', 'computer-rail-subtitle', 'Recently added'), list);
  }
  page.append(element(doc, 'p', 'computer-quiet', 'Select a movie to see its details.'));
  host.append(page);
  return { recentCards, dispose() { for (const dispose of disposers) dispose(); } };
}

function movieDetails(host, movie, { loadImage, cover, close, play, offline, missing, onAddToPlaylist }) {
  const doc = host.ownerDocument;
  const { entry } = movie;
  const heading = titled(element(doc, 'h2', 'computer-detail-title', movie.title), movie.title, movie.error);
  const back = button(doc, 'Back', close);
  const header = element(doc, 'div', 'computer-detail-header');
  header.append(back, heading);
  const dropRegion = element(doc, 'div');
  computerEqControl(dropRegion, header, itemTarget(entry, movie.title));
  if (movie.error) header.title = movie.error;
  cover ??= computerCover(doc, movie, { loadImage, poster: true, large: true, priority: 30 });
  cover.update(movie);
  const { tile } = cover;
  const disconnected = Boolean(offline?.(entry));
  const gone = missing?.(entry);
  const unavailable = Boolean(movie.error || disconnected || gone);
  if (gone && !disconnected) {
    heading.classList.add('has-error');
    heading.title = COMPUTER_MISSING_TOOLTIP;
  }
  let detachPosterDrag;
  if (!unavailable) {
    detachPosterDrag = attachCollectionDrag(tile, () => movie);
    attachCollectionDrag(heading, () => movie);
  }
  const actions = element(doc, 'div', 'computer-album-actions');
  const start = button(doc, 'Play from the beginning', () => play([entry], 0, { startAt: 0 }, undefined, start), true);
  const controls = { back, start };
  actions.append(start);
  if (onAddToPlaylist) {
    const add = button(doc, 'Add to playlist', () => onAddToPlaylist(movie));
    controls.playlist = add;
    add.disabled = unavailable;
    actions.append(add);
  }
  tagDetailActions(header, 'movieAction', controls);
  const release = bindVideoResume(actions, entry, (options, target) => play([entry], 0, options, undefined, target || start),
    { focus: start, movieAction: 'resume' });
  const list = element(doc, 'dl', 'computer-movie-facts');
  function field(name, values) {
    if (!values.some(Boolean)) return;
    list.append(element(doc, 'dt', '', name));
    for (const value of values.filter(Boolean)) {
      const line = element(doc, 'dd', 'computer-detail-title', value);
      line.title = value;
      list.append(line);
    }
  }
  const trackName = (track) => track.language || track.title || '';
  const audioTracks = entry.audio_tracks?.length ? entry.audio_tracks : entry.acodec ? [{
    codec: entry.acodec, channels: entry.channels,
  }] : [];
  field('Size', [sizeText(entry.size)]);
  field('Resolution', [facts(entry.width && entry.height && `${entry.width} \u00d7 ${entry.height}`, movieResolution(entry))]);
  field('Codecs', [movieCodecs(entry)]);
  const defaultIndex = Math.max(0, audioTracks.findIndex((track) => track.default));
  field('Audio', audioTracks.map((track, index) => facts(
    trackName(track), movieCodec(track.codec),
    track.layout || track.channel_layout || audioLayout(track.channels ?? (index === defaultIndex ? entry.channels : undefined)),
  ) || `Track ${index + 1}`));
  field('Subtitles', [
    ...(entry.subtitle_tracks || []).map((track, index) => trackName(track) || `Track ${index + 1}`),
    ...(entry.subs || []).map((rel) => fileName({ rel })),
  ]);
  field('Path', [entry.rel]);
  const length = titled(element(doc, 'div', 'computer-quiet', facts(entry.year, totalLengthText(entry))), durationTooltip(entry));
  dropRegion.append(header);
  if (disconnected) dropRegion.append(offlineBadge(doc));
  dropRegion.append(actions, tile, length, list);
  host.append(dropRegion);
  return { back, start, cover, dispose({ keepCover } = {}) {
    detachPosterDrag?.();
    tile.draggable = false;
    if (release) release();
    if (!keepCover) cover.dispose();
  } };
}
