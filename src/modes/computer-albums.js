import { computerArtSource, loadArtworkImage } from '../lib/artwork.js';
import { discNumber, formatDetails, pluralCount, totalDurationText } from '../lib/computer-catalog.js';
import { artworkInitials, initialsHue } from '../lib/initials.js';
import { mountComputerWindow } from './computer-window.js';
import { mountComputerTable, trackColumns } from './computer-table.js';

const CARD_WIDTH = 156;
const CARD_HEIGHT = 230;
const CARD_GAP = 12;

const songCount = (count) => pluralCount(count, 'song');

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function computerCover(doc, item, { priority = 10, loadImage = loadArtworkImage, poster = false, large = false } = {}) {
  const tile = element(doc, 'span', `card-thumb computer-cover${poster ? ' computer-poster' : ''}`);
  tile.setAttribute('aria-hidden', 'true');
  const placeholder = element(doc, 'span', 'placeholder has-initials');
  const initials = element(doc, 'span', 'ph-initials', artworkInitials(item.title));
  initials.style.setProperty?.('--ph-hue', String(initialsHue(item.title)));
  placeholder.append(initials);
  tile.append(placeholder);
  const source = computerArtSource(item.artEntryId, { large });
  if (!source) return { tile };

  const img = doc.createElement('img');
  img.alt = '';
  tile.append(img);
  const controller = new AbortController();
  const { signal } = controller;
  // The row is inserted before the shared loader checks that it is connected.
  Promise.resolve().then(() => {
    if (!signal.aborted) return loadImage(img, source, { priority, signal });
  }).then(() => {
    if (!signal.aborted) img.classList.add('loaded');
  }).catch(() => {
    if (!signal.aborted) img.classList.add('errored');
  });
  return { tile, dispose: () => controller.abort() };
}

export function mountAlbumGrid(host, options) {
  return mountComputerCards(host, {
    ...options, label: 'Albums',
    describe: (album) => ({
      subtitle: album.artist,
      facts: [album.year, songCount(album.tracks.length)].filter(Boolean).join(' · '),
    }),
  });
}

export function mountComputerCards(host, {
  onOpen, onPlay, selected, loadImage, windowOptions, label, describe,
  poster = false, width = CARD_WIDTH, height = CARD_HEIGHT,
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
  const stride = height + CARD_GAP;
  if (poster) viewport.classList.add('computer-poster-scroll');

  function mark(card, item) {
    if (selected) card.setAttribute('aria-pressed', String(selected(item)));
  }

  const windowed = mountComputerWindow(viewport, cards, {
    ...windowOptions,
    stride,
    columnWidth: width,
    columnGap: CARD_GAP,
    indexOfKey: (key) => items.findIndex((item) => item.key === key),
    placeWindow({ start, total, columns }) {
      space.style.height = `${Math.max(0, total - CARD_GAP)}px`;
      cards.style.top = `${start / columns * stride}px`;
      cards.style.gridTemplateColumns = `repeat(${columns}, minmax(0, ${width}px))`;
    },
    makeRow(index) {
      const item = items[index];
      const { subtitle, facts, badges } = describe(item);
      const card = element(doc, 'button', 'card computer-album-card');
      card.type = 'button';
      card.style.height = `${height}px`;
      card.title = item.error || [item.title, subtitle].filter(Boolean).join(' · ');
      card.classList.toggle('has-error', Boolean(item.error));
      const { tile, dispose } = computerCover(doc, item, { loadImage, poster });
      const body = element(doc, 'span', 'computer-card-body');
      const title = element(doc, 'span', 'computer-card-title', item.title);
      title.title = item.error || item.title;
      body.append(title, element(doc, 'span', 'computer-card-artist', subtitle));
      const foot = element(doc, 'span', badges ? 'computer-card-facts computer-badges' : 'computer-card-facts', facts);
      for (const badge of badges || []) foot.append(element(doc, 'span', 'computer-badge', badge));
      body.append(foot);
      card.append(tile, body);
      mark(card, item);
      card.addEventListener('click', () => onOpen(item, index));
      if (onPlay) {
        card.addEventListener('dblclick', () => onPlay(item));
        card.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          if (!event.repeat) onPlay(item);
        });
      }
      return { node: card, key: item.key, item, dispose };
    },
  });

  return {
    viewport,
    focus: windowed.focus,
    focusedRow: windowed.focusedRow,
    update(next, top, restoreFocus) {
      items = next;
      windowed.update(items.length, top, restoreFocus);
    },
    markSelection() { windowed.forEachRow(({ node, item }) => mark(node, item)); },
    destroy() { windowed.destroy(); viewport.remove(); },
  };
}

export function mountAlbumPage(host, album, {
  onBack, onPlay, currentId, technical, loadImage, windowOptions, restoreFocus, scrollTop, visibleTracks = album.tracks,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  page.setAttribute('aria-label', album.title);
  const back = element(doc, 'button', 'btn computer-album-back', 'Back');
  back.type = 'button';
  back.addEventListener('click', onBack);
  const hero = element(doc, 'div', 'computer-album-hero');
  const { tile, dispose } = computerCover(doc, album, { priority: 30, loadImage });
  const details = element(doc, 'div', 'computer-album-details');
  const actions = element(doc, 'div', 'computer-album-actions');
  const play = element(doc, 'button', 'btn btn-primary', 'Play');
  const shuffle = element(doc, 'button', 'btn', 'Shuffle');
  play.type = shuffle.type = 'button';
  play.addEventListener('click', () => onPlay(0));
  shuffle.addEventListener('click', () => onPlay(Math.floor(Math.random() * album.tracks.length), { shuffle: true }));
  actions.append(play, shuffle);
  const albumTitle = element(doc, 'h2', 'computer-detail-title', album.title);
  albumTitle.title = album.error || album.title;
  if (album.error) albumTitle.classList.add('has-error');
  details.append(
    albumTitle,
    element(doc, 'div', 'computer-album-artist', album.artist),
    element(doc, 'div', 'computer-quiet', [
      album.year, album.genre, songCount(album.tracks.length),
      album.duration && totalDurationText(album.duration),
    ].filter(Boolean).join(' · ')),
    element(doc, 'div', 'computer-album-format', album.format === 'Mixed' ? 'Mixed formats' : formatDetails(album.tracks[0])),
    actions,
  );
  hero.append(tile, details);
  page.append(back, hero);
  host.append(page);

  const table = mountComputerTable(page, {
    columns: trackColumns(album), label: 'Album tracks', layout: 'tracks',
    onPlay, currentId, technical, windowOptions,
  });
  const discs = album.tracks.map(discNumber);
  const showDiscs = discs[0] !== discs.at(-1);
  const rows = [];
  const visible = new Set(visibleTracks);
  let lastDisc;
  album.tracks.forEach((entry, index) => {
    if (!visible.has(entry)) return;
    if (showDiscs && discs[index] !== lastDisc) rows.push({ heading: `Disc ${discs[index]}` });
    lastDisc = discs[index];
    rows.push({ entry, index });
  });
  table.update(rows, undefined, scrollTop, restoreFocus);

  return {
    focus: () => back.focus(),
    viewport: table.viewport,
    focusedRow: table.focusedRow,
    markPlaying: table.markPlaying,
    destroy() { dispose?.(); table.destroy(); page.remove(); },
  };
}
