import {
  audioLayout, durationText, entrySearch, episodeCode, fileName, movieBadges, movieCodec,
  movieCodecs, movieResolution, pluralCount, sizeText, sortBy, totalDurationText,
} from '../lib/computer-catalog.js';
import { mountAlbumGrid, mountComputerCards, computerCover } from './computer-albums.js';
import { normalizeChapters } from './computer-chapters.js';
import { mountComputerTable, SONG_COLUMNS, VIDEO_COLUMNS } from './computer-table.js';

const facts = (...parts) => parts.filter(Boolean).join(' · ');
const songs = (count) => pluralCount(count, 'song');
const lengthOf = ({ duration }) => duration > 0 ? totalDurationText(duration) : '';
const actionColumn = { name: 'Play', action: true };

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
  node.title = error || title;
  if (error) node.classList.add('has-error');
  return node;
}

function detailPage(host, item, onBack) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  page.setAttribute('aria-label', item.title);
  const header = element(doc, 'div', 'computer-detail-header');
  const back = button(doc, 'Back', onBack);
  header.append(back);
  page.append(header);
  host.append(page);
  return { page, header, back, focus: () => back.focus() };
}

function remember(list, item, index, part) {
  return { key: item.key, index, top: list.viewport.scrollTop, part };
}

function update(list, rows, saved, { part, table = false, leading } = {}) {
  const location = saved?.part === part ? saved : null;
  const restore = location?.key != null ? location : null;
  if (table) list.update(rows, undefined, location?.top, restore, leading);
  else list.update(rows, location?.top, restore);
}

export function mountGroupCards(host, type, entries, { open, loadImage, windowOptions, saved, empty }) {
  const [label, detail, describe, poster] = {
    artists: ['Artists', 'artist', (item) => ({
      facts: facts(pluralCount(item.albums.length, 'album'), songs(item.entries.length)),
    })],
    shows: ['Shows', 'show', (item) => ({
      facts: facts(pluralCount(item.seasons.size, 'season'), pluralCount(item.entries.length, 'episode')),
    }), true],
    audiobooks: ['Audiobooks', 'book', (item) => ({
      subtitle: item.author, facts: lengthOf(item),
    })],
  }[type];
  const cards = mountComputerCards(host, {
    label, describe, poster, width: poster ? 144 : undefined, height: poster ? 290 : undefined,
    onOpen: (item, index) => open(detail, item.key, remember(cards, item, index)),
    loadImage, windowOptions,
  });
  update(cards, entries, saved);
  return { ...cards, empty: entries.length ? '' : empty(label.toLowerCase()) };
}

export function mountGenres(host, entries, { open, currentId, technical, windowOptions, saved, empty }) {
  const table = mountComputerTable(host, {
    columns: [
      { name: 'Genre', key: (entry) => entry.title, wrap: true },
      { name: 'Songs', key: (entry) => songs(entry.entries.length) },
    ],
    label: 'Genres', layout: 'genres', currentId, technical, windowOptions, structured: true,
  });
  const rows = entries.map((item, index) => ({
    key: item.key, entry: item, markPlaying: false, openOnClick: true,
    action: () => open('genre', item.key, remember(table, item, index)),
  }));
  update(table, rows, saved, { table: true });
  return { ...table, empty: rows.length ? '' : empty('genres') };
}

export function mountMusicCollection(host, item, albums, {
  type, onBack, open, play, loadImage, currentId, technical, windowOptions, saved, query, empty,
}) {
  const doc = host.ownerDocument;
  const { page, header, focus } = detailPage(host, item, onBack);
  const title = titled(element(doc, 'h2', 'computer-detail-title', item.title), item.title, item.error);
  header.append(title);
  let allSongs;
  if (type === 'artist') {
    allSongs = sortBy(item.entries, (song) => song.title || fileName(song));
    page.classList.add('computer-artist-page');
    header.append(
      button(doc, 'Play all', () => play(allSongs, 0), true),
      button(doc, 'Shuffle', () => play(allSongs, Math.floor(Math.random() * allSongs.length), { shuffle: true })),
    );
  }

  const matches = entrySearch(query);
  const visibleAlbums = matches ? albums.filter((album) => album.tracks.some(matches)) : albums;
  const grid = mountAlbumGrid(page, {
    loadImage, windowOptions,
    ...(type === 'artist' ? { width: 108, height: 182 } : {}),
    onOpen: (album, index) => open('album', album.key, remember(grid, album, index, 'albums')),
  });
  grid.viewport.hidden = !visibleAlbums.length;
  update(grid, visibleAlbums, saved, { part: 'albums' });

  let table;
  if (type === 'artist') {
    const entries = matches ? allSongs.filter(matches) : allSongs;
    table = mountComputerTable(page, {
      columns: SONG_COLUMNS, layout: 'songs', label: 'Artist songs', currentId, technical, windowOptions,
      onPlay: (index) => play(entries, index),
    });
    table.viewport.hidden = !entries.length;
    update(table, entries, saved, { part: 'songs', table: true });
  }
  return {
    focus, empty: visibleAlbums.length ? '' : empty(type === 'artist' ? 'songs' : 'albums'),
    focusedRow() {
      const row = grid.focusedRow();
      if (row) return { ...row, part: 'albums' };
      const song = table?.focusedRow();
      return song && { ...song, part: 'songs' };
    },
    markPlaying: table?.markPlaying,
    destroy() { grid.destroy(); table?.destroy(); page.remove(); },
  };
}

const folderEntries = (folder) => folder.entries.slice(folder.start, folder.end);

export function mountFolderBrowser(host, tree, folder, {
  kind, query, open, onBack, goToFolder, play, currentId, technical, windowOptions, saved, empty,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  const isVideo = kind === 'videos';
  const noun = isVideo ? 'video' : 'song';
  const matches = entrySearch(query, { paths: true });
  const entries = matches
    ? (folder ? folderEntries(folder) : tree.roots.flatMap(folderEntries)).filter(matches)
    : (folder?.files || []);
  const directories = matches ? [] : folder ? [...folder.children.values()] : tree.roots;
  let back;
  if (folder) {
    const header = element(doc, 'div', 'computer-detail-header');
    back = button(doc, 'Back', onBack);
    const crumbs = element(doc, 'nav', 'computer-breadcrumbs');
    crumbs.setAttribute('aria-label', 'Folder path');
    const ancestors = [];
    for (let parent = folder.parent; parent; parent = parent.parent) ancestors.unshift(parent);
    for (const part of [null, ...ancestors, folder]) {
      if (part) crumbs.append(element(doc, 'span', 'computer-crumb-divider', '/'));
      const current = part === folder;
      const name = part?.title || 'Folders';
      const crumb = current ? element(doc, 'span', 'computer-detail-title', name)
        : button(doc, name, () => goToFolder(part?.key));
      crumb.title = part?.path || name;
      if (current) {
        titled(crumb, part.path, part.error);
        crumb.setAttribute('aria-current', 'location');
      }
      crumbs.append(crumb);
    }
    const playFolder = button(doc, 'Play folder', () => play(folderEntries(folder), 0), true);
    playFolder.disabled = folder.start === folder.end;
    header.append(back, crumbs, playFolder);
    page.append(header);
  }
  if (folder?.error) page.title = folder.error;
  host.append(page);

  const table = mountComputerTable(page, {
    columns: isVideo ? VIDEO_COLUMNS : SONG_COLUMNS, layout: isVideo ? 'videos' : 'songs',
    label: folder?.title || 'Folders', currentId, technical, windowOptions,
    onPlay: (index) => play(entries, index),
  });
  const rows = directories.map((directory, index) => ({
    key: directory.key, folder: directory, facts: pluralCount(directory.end - directory.start, noun),
    action: () => open('folder', directory.key, remember(table, directory, index)),
  }));
  update(table, entries, saved, { table: true, leading: rows });
  table.viewport.hidden = !entries.length && !rows.length;
  return {
    ...table, focus: () => back ? back.focus() : table.focus(0),
    empty: entries.length || rows.length ? '' : empty(folder || matches ? `${noun}s` : 'folders'),
    destroy() { table.destroy(); page.remove(); },
  };
}

function episodeTitle(entry, show) {
  const title = entry.title?.trim();
  if (title && title.toLowerCase() !== show.title.toLowerCase()) return title;
  const stem = fileName(entry).replace(/\.[^.]+$/u, '');
  const suffix = stem.split(/S\d{1,3}E\d{1,3}/iu)[1]?.replace(/^[ ._-]+/u, '').replace(/[._]/gu, ' ').trim();
  return suffix || title || show.title;
}

export function mountShowPage(host, show, { onBack, play, currentId, technical, windowOptions, saved, query, empty }) {
  const doc = host.ownerDocument;
  const { page, header, focus } = detailPage(host, show, onBack);
  header.append(titled(element(doc, 'h2', 'computer-detail-title', show.title), show.title, show.error));
  const matches = entrySearch(query);
  const rows = [];
  for (const [season, episodes] of show.seasons) {
    const start = rows.length;
    episodes.forEach((entry, index) => {
      const title = episodeTitle(entry, show);
      if (!matches || matches({ ...entry, title })) {
        rows.push({ entry: { ...entry, title }, action: () => play(episodes, index) });
      }
    });
    if (rows.length > start) rows.splice(start, 0, { heading: season == null ? 'Episodes' : `Season ${season}` });
  }
  const table = mountComputerTable(page, {
    columns: [
      { name: 'Episode', key: episodeCode },
      { name: 'Title', key: (entry) => entry.title, wrap: true },
      { name: 'Length', key: lengthOf },
      actionColumn,
    ],
    label: 'Show episodes', layout: 'episodes', currentId, technical, windowOptions, structured: true,
  });
  update(table, rows, saved, { table: true });
  table.viewport.hidden = !rows.length;
  return {
    ...table, focus, empty: rows.length ? '' : empty('episodes'),
    destroy() { table.destroy(); page.remove(); },
  };
}

export function mountBookPage(host, book, { onBack, play, playBook, currentId, technical, loadImage, windowOptions, saved, query, empty }) {
  const doc = host.ownerDocument;
  const { page, header, focus } = detailPage(host, book, onBack);
  const hero = element(doc, 'div', 'computer-album-hero computer-book-hero');
  const { tile, dispose } = computerCover(doc, book, { loadImage, large: true, priority: 30 });
  const details = element(doc, 'div', 'computer-album-details');
  details.append(
    titled(element(doc, 'h2', 'computer-detail-title', book.title), book.title, book.error),
    titled(element(doc, 'div', 'computer-card-title', book.author), book.author),
    titled(element(doc, 'div', 'computer-card-title', book.narrator ? `Narrator ${book.narrator}` : ''), book.narrator),
    element(doc, 'div', 'computer-quiet', lengthOf(book)),
  );
  header.append(button(doc, 'Play', () => playBook(book), true));
  hero.append(tile, details);
  page.append(hero);
  const single = book.entries.length === 1;
  const first = book.entries[0];
  const chapters = single ? normalizeChapters(first.chapters) : [];
  const chapterList = chapters.length > 0;
  const rows = chapterList
    ? chapters.map(({ title, start }, index) => ({
      entry: { ...first, title: title || `Chapter ${index + 1}`, number: index + 1, start },
      key: start, markPlaying: false, action: () => play(book.entries, 0, { startAt: start }),
    }))
    : book.entries.map((entry, index) => ({ entry, action: () => playBook(book, index) }));
  const matches = entrySearch(query);
  const visible = matches ? rows.filter(({ entry }) => matches(entry)) : rows;
  if (!chapterList && single && !matches) {
    page.append(element(doc, 'div', 'computer-quiet', 'No chapters found.'));
    return { focus, destroy() { dispose?.(); page.remove(); } };
  }
  const table = mountComputerTable(page, {
    columns: chapterList ? [
      { name: 'Chapter', key: (entry) => entry.number },
      { name: 'Title', key: (entry) => entry.title, wrap: true },
      { name: 'Start', key: (entry) => durationText(entry.start) },
      actionColumn,
    ] : SONG_COLUMNS,
    label: chapterList ? 'Chapters' : 'Book files', layout: chapterList ? 'chapters' : 'songs',
    currentId, technical, windowOptions, structured: true,
  });
  update(table, visible, saved, { table: true });
  table.viewport.hidden = !visible.length;
  return {
    ...table, focus, empty: visible.length ? '' : empty(chapterList ? 'chapters' : 'files'),
    destroy() { dispose?.(); table.destroy(); page.remove(); },
  };
}

export function mountMovies(host, { play, loadImage, windowOptions, technical, empty, onBack }) {
  const doc = host.ownerDocument;
  const split = element(doc, 'div', 'computer-movies');
  const side = element(doc, 'aside', 'computer-movie-side');
  side.setAttribute('aria-label', 'Movie details');
  let selected;
  let origin;
  let details;
  let movies = [];
  const cards = mountComputerCards(split, {
    label: 'Movies', poster: true, width: 144, height: 310, loadImage, windowOptions,
    describe: (movie) => ({
      subtitle: facts(movie.entry.year, lengthOf(movie.entry)),
      badges: [...movieBadges(movie.entry), technical() && movieCodecs(movie.entry)].filter(Boolean),
    }),
    selected: (movie) => movie.key === selected?.key,
    onOpen(movie, index) {
      if (selected?.key === movie.key) return;
      origin = remember(cards, movie, index);
      selected = movie;
      drawDetails();
    },
    onPlay: (movie) => play([movie.entry], 0),
  });
  split.append(side);
  host.append(split);

  function drawDetails() {
    details?.dispose();
    side.replaceChildren();
    side.scrollTop = 0;
    cards.markSelection();
    details = selected ? movieDetails(side, selected, { loadImage, close: onBack, play }) : null;
    if (!details) side.append(element(doc, 'p', 'computer-quiet', 'Select a movie.'));
  }

  function close() {
    if (!selected) return false;
    selected = null;
    drawDetails();
    const index = movies.findIndex((movie) => movie.key === origin.key);
    cards.update(movies, origin.top, { ...origin, index });
    return true;
  }

  return {
    ...cards, close, hasDetails: () => Boolean(selected),
    update(next, top) {
      movies = next;
      const movie = movies.find(({ key }) => key === selected?.key);
      if (movie !== selected || !side.children.length) {
        const focus = side.contains(doc.activeElement);
        selected = movie;
        drawDetails();
        if (focus) (details?.back || cards.viewport).focus();
      }
      split.hidden = !movies.length;
      cards.update(next, top);
      this.empty = movies.length ? '' : empty('movies');
    },
    destroy() { details?.dispose(); cards.destroy(); split.remove(); },
  };
}

function movieDetails(host, movie, { loadImage, close, play }) {
  const doc = host.ownerDocument;
  const { entry } = movie;
  const heading = titled(element(doc, 'h2', 'computer-detail-title', movie.title), movie.title, movie.error);
  const back = button(doc, 'Back', close);
  const header = element(doc, 'div', 'computer-detail-header');
  header.append(back, heading);
  const { tile, dispose } = computerCover(doc, movie, { loadImage, poster: true, large: true, priority: 30 });
  const actions = element(doc, 'div', 'computer-album-actions');
  actions.append(
    button(doc, 'Play', () => play([entry], 0), true),
    button(doc, 'Play from the beginning', () => play([entry], 0, { startAt: 0 })),
  );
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
  field('Resolution', [facts(entry.width && entry.height && `${entry.width} × ${entry.height}`, movieResolution(entry))]);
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
  host.append(header, actions, tile, element(doc, 'div', 'computer-quiet', facts(entry.year, lengthOf(entry))), list);
  return { back, dispose: () => dispose?.() };
}
