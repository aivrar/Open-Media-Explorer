import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget, itemTarget } from '../lib/eq-computer-pins.js';
import { bindVideoResume } from './computer-video-resume.js';
import {
  audioLayout, durationTooltip, entrySearch, episodeCode, episodeTitle, fileName, movieBadges, movieCodec,
  movieCodecs, movieResolution, sizeText, totalLengthText,
} from '../lib/computer-catalog.js';
import { COMPUTER_MISSING_TOOLTIP } from '../lib/computer-play.js';
import {
  mountComputerCards, computerCover, computerCoverToken, offlineBadge, restoreDetailAction, tagDetailActions,
} from './computer-albums.js';
import { computerTableSort, mountComputerTable } from './computer-table.js';
import { isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';
import { computerGroupStar } from './computer-star.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import {
  facts, actionColumn, showScope, syncShuffleButton, element, button, titled, detailPage, remember, update,
} from './computer-groups.js';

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
