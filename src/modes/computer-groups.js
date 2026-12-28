import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget, groupTarget } from '../lib/eq-computer-pins.js';
import {
  durationTooltip, entrySearch, groupSearch, pluralCount, searchGroups, totalLengthText,
} from '../lib/computer-catalog.js';
import { bookResumeInfo, isComputerShuffleScopeActive } from '../lib/computer-play.js';
import {
  mountAlbumGrid, mountComputerCards, mountMusicHeroActions, computerCover, offlineBadge,
  onFolderSpaceDoubleClick, restoreDetailAction, tagDetailActions,
} from './computer-albums.js';
import {
  AUDIO_COLUMNS, audioTableSort, computerTableSort, mountComputerTable, SONG_COLUMNS, trackColumns,
} from './computer-table.js';
import { isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';
import { computerGroupStar } from './computer-star.js';

export const facts = (...parts) => parts.filter(Boolean).join(' \u00b7 ');
export const songs = (count) => pluralCount(count, 'song');
export const actionColumn = { name: 'Play', action: true };
const artistScope = (artist) => (artist ? { kind: 'artist', key: `artist:${artist.key}`, label: `Artist: ${artist.title}` } : null);
export const showScope = (show) => (show ? { kind: 'show', key: `show:${show.key}`, label: `Show: ${show.title}` } : null);

export function syncShuffleButton(node, scope, activeTitle, inactiveTitle) {
  if (!node) return;
  const active = Boolean(scope) && isComputerShuffleScopeActive(scope);
  if (active) node.classList?.add?.('is-active');
  else node.classList?.remove?.('is-active');
  node.setAttribute('aria-pressed', String(active));
  node.title = active ? activeTitle : inactiveTitle;
}

export function element(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function button(doc, text, action, primary = false) {
  const node = element(doc, 'button', primary ? 'btn btn-primary' : 'btn', text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export function titled(node, title, error) {
  node.title = title;
  if (error) node.classList.add('has-error');
  return node;
}

export function detailPage(host, item, onBack) {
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

export function remember(list, item, index, part) {
  return { key: item.key, index, top: list.position?.() ?? list.viewport.scrollTop, part };
}

export function update(list, rows, saved, { part, table = false, leading, sort, reuse = false } = {}) {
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

export function musicSongsPage(host, item, { loadImage, heroCover, coverSource, actions, count, eqTarget }) {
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
