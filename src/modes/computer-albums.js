import {
  computerArtSource, computerArtToken, computerArtworkTile, loadArtworkImage, peekComputerArtUrl,
} from '../lib/artwork.js';
import { discNumber, durationTooltip, entrySearch, pluralCount, totalLengthText } from '../lib/computer-catalog.js';
import { COMPUTER_OFFLINE_TOOLTIP, isComputerShuffleScopeActive } from '../lib/computer-play.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import { mountComputerWindow } from './computer-window.js';
import { mountComputerTable, trackColumns } from './computer-table.js';
import { computerFileStar, computerGroupStar } from './computer-star.js';

const CARD_WIDTH = 156;
const CARD_HEIGHT = 230;
const CARD_GAP = 12;
const COMPACT_CARD_WIDTH = 170;
const ARTIST_CARD_WIDTH = 224;
const ARTIST_CARD_HEIGHT = 74;

const songCount = (count) => pluralCount(count, 'song');

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function coverOf(item, { large = false, coverSource } = {}) {
  const blockArt = 'artError' in item ? Boolean(item.artError) : Boolean(item.error);
  const source = !blockArt && (coverSource ? coverSource(item) : computerArtSource(item.artEntryId, { large }));
  return { source: source || '', folderArtKey: coverSource ? item.key : undefined };
}

/** Changes when the picture a card shows for `item` has been forgotten. */
export function computerCoverToken(item, options) {
  const { source, folderArtKey } = coverOf(item, options);
  return computerArtToken(source, { folderArtKey });
}

export function computerCover(doc, item, {
  priority = 10, loadImage = loadArtworkImage, poster = false, large = false, coverSource,
} = {}) {
  const tile = computerArtworkTile(doc, item.title);
  if (poster) tile.classList.add('computer-poster');
  const { source, folderArtKey } = coverOf(item, { large, coverSource });
  if (!source) return { tile };

  const img = doc.createElement('img');
  img.alt = '';
  const cachedUrl = loadImage === loadArtworkImage ? peekComputerArtUrl(source, { folderArtKey }) : '';
  if (cachedUrl) {
    img.decoding = 'sync';
    img.src = cachedUrl;
    img.classList.add('loaded');
    img.addEventListener('error', () => {
      if ((img.getAttribute('src') ?? img.src) !== cachedUrl) return;
      img.classList.remove('loaded');
      if (coverSource) img.remove();
      else img.classList.add('errored');
    }, { once: true });
    tile.append(img);
    return { tile, dispose() { img.removeAttribute('src'); } };
  }

  img.loading = 'lazy';
  img.decoding = 'async';
  tile.append(img);
  const controller = new AbortController();
  const { signal } = controller;
  // The row is inserted before the shared loader checks that it is connected.
  Promise.resolve().then(async () => {
    if (signal.aborted) return;
    try {
      await loadImage(img, source, { priority, signal, folderArtKey });
      if (!signal.aborted) img.classList.add('loaded');
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') return;
      if (coverSource) img.remove();
      else img.classList.add('errored');
    }
  });
  return { tile, dispose() {
    controller.abort();
    img.removeAttribute('src');
  } };
}

function sameAlbum(a, b) {
  return a.key === b.key && a.title === b.title && a.artist === b.artist && a.year === b.year
    && a.tracks.length === b.tracks.length && a.duration === b.duration
    && a.duration_estimated === b.duration_estimated
    && a.artEntryId === b.artEntryId && a.artError === b.artError && a.error === b.error;
}

export function mountAlbumGrid(host, options) {
  return mountComputerCards(host, {
    ...options, label: 'Albums', sameItem: options.sameItem || sameAlbum,
    describe(album) {
      const facts = [album.year, songCount(album.tracks.length), totalLengthText(album)].filter(Boolean);
      return {
        subtitle: album.artist,
        facts: options.artist
          ? facts.map((part) => String(part).replaceAll(' ', '\u00a0')).join(' \u00b7\u00a0')
          : facts.join(' \u00b7 '),
        factsTooltip: durationTooltip(album),
      };
    },
  });
}

export function mountComputerCards(host, {
  onOpen, onPlay, selected, loadImage, windowOptions, label, describe, fileEntry, cardAction, offline, coverSource,
  poster = false, width = CARD_WIDTH, height = CARD_HEIGHT, artist, compact, overscan, controls, expanded, sameItem,
}) {
  const doc = host.ownerDocument;
  const viewport = element(doc, 'div', 'computer-viewport computer-album-scroll');
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', label);
  const space = element(doc, 'div', 'computer-grid-space');
  const cards = element(doc, 'div', 'computer-album-grid');
  space.append(cards);
  viewport.append(space);
  host.append(viewport);
  let items = [];
  const cardWidth = () => artist ? ARTIST_CARD_WIDTH : width;
  const stride = () => (artist ? ARTIST_CARD_HEIGHT : height) + CARD_GAP;
  if (poster) viewport.classList.add('computer-poster-scroll');
  if (artist) viewport.classList.add('computer-artist-albums');
  else viewport.style.setProperty?.('--computer-card-height', `${height}px`);

  function mark(card, item) {
    if (selected) card.setAttribute('aria-pressed', String(selected(item)));
    if (expanded) card.setAttribute('aria-expanded', String(expanded(item)));
  }

  const windowed = mountComputerWindow(viewport, cards, {
    ...windowOptions,
    stride,
    columnWidth: cardWidth,
    columnGap: CARD_GAP,
    overscan,
    horizontalStride: () => artist && compact?.matches ? COMPACT_CARD_WIDTH + CARD_GAP : 0,
    indexOfKey: (key) => items.findIndex((item) => item.key === key),
    placeWindow({ start, total, columns, horizontal, step }) {
      const size = `${Math.max(0, total - CARD_GAP)}px`;
      space.style.width = horizontal ? size : '';
      space.style.height = horizontal ? 'var(--computer-artist-card-height)' : size;
      cards.style.top = horizontal ? '0' : `${start / columns * step}px`;
      cards.style.left = horizontal ? `${start * step}px` : '';
      cards.style.right = horizontal ? 'auto' : '';
      cards.style.gridAutoColumns = horizontal ? `${step - CARD_GAP}px` : '';
      cards.style.gridTemplateColumns = horizontal ? '' : `repeat(${columns}, minmax(0, ${cardWidth()}px))`;
    },
    makeRow(index) {
      const item = items[index];
      // A reused card keeps its picture; its place in the list can change.
      const at = { index, item };
      const { subtitle, subtitleTooltip, facts, factsTooltip, badges, progress } = describe(item);
      const disconnected = offline?.(item.entry);
      const error = disconnected ? COMPUTER_OFFLINE_TOOLTIP : item.error;
      const cover = disconnected ? { ...item, error, artError: 'artError' in item ? item.artError : item.error } : item;
      const card = element(doc, 'button', 'card computer-album-card');
      card.type = 'button';
      attachCollectionDrag(card, () => at.item);
      card.style.height = artist ? 'var(--computer-artist-card-height)' : `${height}px`;
      card.title = error || item.path || [item.title, subtitle].filter(Boolean).join(' \u00b7 ');
      card.classList.toggle('has-error', Boolean(error));
      // Not connected still asks for the picture (the app serves its cached copy); only the
      // item's own error keeps the initials tile.
      const { tile, dispose } = computerCover(doc, cover, { loadImage, poster, coverSource });
      const artToken = computerCoverToken(item, { coverSource });
      // A thin strip along the cover's bottom edge shows how far a book has been heard.
      if (progress > 0) {
        const bar = element(doc, 'span', 'computer-card-progress');
        bar.setAttribute('aria-hidden', 'true');
        const fill = element(doc, 'span', 'computer-card-progress-fill');
        fill.style.width = `${(Math.min(1, progress) * 100).toFixed(2)}%`;
        bar.append(fill);
        tile.append(bar);
      }
      const body = element(doc, 'span', 'computer-card-body');
      const title = element(doc, 'span', 'computer-card-title', item.title);
      title.title = disconnected ? error : item.title;
      const caption = element(doc, 'span', 'computer-card-artist', subtitle);
      if (subtitle) caption.title = disconnected ? error : subtitleTooltip || subtitle;
      body.append(title, caption);
      const foot = element(doc, 'span', badges ? 'computer-card-facts computer-badges' : 'computer-card-facts', facts);
      if (facts) foot.title = disconnected ? error : factsTooltip || facts;
      for (const badge of badges || []) {
        const label = element(doc, 'span', 'computer-badge', badge);
        label.title = disconnected ? error : badge;
        foot.append(label);
      }
      body.append(foot);
      card.append(tile, body);
      mark(card, item);
      if (controls) card.setAttribute('aria-controls', controls);
      card.addEventListener('click', (event) => {
        if (!controls || (event.detail ?? 0) <= 1) onOpen(at.item, at.index, event);
      });
      if (onPlay) card.addEventListener('dblclick', () => onPlay(at.item));
      if (onPlay || controls) {
        card.addEventListener('keydown', (event) => {
          if (event.defaultPrevented || event.isComposing || event.key !== 'Enter') return;
          event.preventDefault();
          if (event.repeat) return;
          if (controls) onOpen(at.item, at.index, event);
          else onPlay(at.item);
        });
      }
      const reindex = function (next) {
        at.index = next;
        at.item = this.item = items[next];
        mark(card, at.item);
      };
      const entry = fileEntry?.(item);
      if (entry) {
        const wrapper = element(doc, 'div', 'computer-file-card');
        const star = computerFileStar(card, entry, item.title);
        wrapper.append(card, star.button);
        return {
          node: wrapper, focusNode: card, key: item.key, item, artToken, dispose, reindex, star: star.button, syncStar: star.sync,
        };
      }
      const action = cardAction?.(at, doc);
      if (!action) return { node: card, key: item.key, item, artToken, dispose, reindex };
      const wrapper = element(doc, 'div', 'computer-file-card computer-folder-card');
      wrapper.append(card, action);
      return { node: wrapper, focusNode: card, key: item.key, item, artToken, dispose, reindex };
    },
  });

  return {
    viewport,
    position: windowed.position,
    captureAnchor: windowed.captureAnchor,
    focus: windowed.focus,
    focusTile: windowed.focusKey,
    anchorTile: windowed.anchorRow,
    focusedRow: windowed.focusedRow,
    // For the A-Z index (computer-alpha-scrubber.js).
    listItems: () => items,
    scrollToIndex: windowed.scrollToIndex,
    topIndex: windowed.topIndex,
    // Brings the card with this key into view (centred) if it is not showing.
    revealTile: (key) => windowed.revealIndex(items.findIndex((item) => item.key === key)),
    // With reuse, cards whose item looks the same (sameItem) and whose picture
    // was not forgotten (a folder rescan) stay mounted, so a live refresh does
    // not reload every picture on screen.
    update(next, top, restoreFocus, { reuse = false } = {}) {
      const previous = items;
      items = next;
      let indexOfRow;
      if (reuse && sameItem && previous.length) {
        const indices = new Map(next.map((item, index) => [item.key, index]));
        indexOfRow = (row) => {
          const index = indices.get(row.key);
          return index != null && sameItem(row.item, next[index])
            && row.artToken === computerCoverToken(next[index], { coverSource }) ? index : -1;
        };
      }
      windowed.update(items.length, top, restoreFocus, indexOfRow);
    },
    markSelection() { windowed.forEachRow(({ node, focusNode, item }) => mark(focusNode || node, item)); },
    markFavorites() { windowed.forEachRow(({ syncStar }) => syncStar?.()); },
    destroy() { windowed.destroy(); viewport.remove(); },
  };
}

export function mountAlbumPage(host, album, {
  onBack, onPlay, currentId, technical, loadImage, windowOptions, restoreFocus, scrollTop, query = '', empty, offline, onOffline,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  page.setAttribute('aria-label', album.title);
  const back = element(doc, 'button', 'btn computer-album-back', 'Back');
  back.type = 'button';
  if (onBack) back.addEventListener('click', onBack);
  const hero = element(doc, 'div', 'computer-album-hero');
  const { tile, dispose } = computerCover(doc, album, { priority: 30, loadImage });
  const details = element(doc, 'div', 'computer-album-details');
  const actions = element(doc, 'div', 'computer-album-actions');
  const scope = { kind: 'album', key: `album:${album.key}`, label: `Album: ${album.title}` };
  const play = element(doc, 'button', 'btn btn-primary', 'Play');
  const shuffle = element(doc, 'button', 'btn computer-shuffle-btn', 'Shuffle');
  play.type = shuffle.type = 'button';
  play.addEventListener('click', () => onPlay(0));
  shuffle.addEventListener('click', () => onPlay(Math.floor(Math.random() * album.tracks.length), { shuffle: true }));
  function syncShuffle() {
    const active = isComputerShuffleScopeActive(scope);
    if (active) shuffle.classList?.add?.('is-active');
    else shuffle.classList?.remove?.('is-active');
    shuffle.setAttribute('aria-pressed', String(active));
    shuffle.title = active ? `Shuffling ${album.title}` : `Shuffle ${album.title}`;
  }
  syncShuffle();
  const star = computerGroupStar(doc, album.tracks, 'album');
  actions.append(play, shuffle, star.button);
  const albumTitle = element(doc, 'h2', 'computer-detail-title', album.title);
  albumTitle.title = album.title;
  if (album.error) hero.title = album.error;
  if (album.error) albumTitle.classList.add('has-error');
  const facts = element(doc, 'div', 'computer-quiet', [
    album.year, album.genre, songCount(album.tracks.length), totalLengthText(album),
  ].filter(Boolean).join(' \u00b7 '));
  const tooltip = durationTooltip(album);
  if (tooltip) facts.title = tooltip;
  details.append(
    albumTitle,
    element(doc, 'div', 'computer-album-artist', album.artist),
    facts,
    element(doc, 'div', 'computer-album-format', album.format === 'Mixed' ? 'Mixed formats' : album.formatDetails),
    actions,
  );
  hero.append(tile, details);
  if (onBack) page.append(back);
  page.append(hero);
  host.append(page);

  const table = mountComputerTable(page, {
    columns: trackColumns(album), label: 'Album tracks', layout: 'tracks',
    onPlay: (index) => onPlay(index), currentId, technical, windowOptions, offline, onOffline,
  });
  const tracks = album.tracks.map((entry, index) => ({ entry, index, disc: discNumber(entry) }));
  const showDiscs = tracks[0]?.disc !== tracks.at(-1)?.disc;
  const screen = {
    updateQuery(text, location) {
      const matches = entrySearch(text);
      const rows = [];
      let lastDisc;
      let visible = 0;
      for (const track of tracks) {
        if (matches && !matches(track.entry)) continue;
        if (showDiscs && track.disc !== lastDisc) rows.push({ heading: `Disc ${track.disc}` });
        lastDisc = track.disc;
        rows.push(track);
        visible++;
      }
      table.update(rows, undefined, location?.top,
        location && (location.key != null || location.anchorKey != null) ? location : null);
      screen.empty = visible ? '' : empty?.('songs') || '';
    },
    focus: () => back.focus(),
    viewport: table.viewport,
    position: table.position,
    captureAnchor: table.captureAnchor,
    focusedRow: table.focusedRow,
    revealEntry: table.revealEntry,
    markPlaying: table.markPlaying,
    syncShuffle,
    markFavorites() { star.sync(); table.markFavorites(); },
    destroy() { dispose?.(); table.destroy(); page.remove(); },
  };
  screen.updateQuery(query, { ...restoreFocus, top: scrollTop });
  return screen;
}
