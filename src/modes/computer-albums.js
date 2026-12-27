import { bindShuffleIndicator } from './computer-shuffle-indicator.js';
import { computerEqControl } from '../lib/eq-computer-controls.js';
import { containerTarget } from '../lib/eq-computer-pins.js';
import {
  computerArtSource, computerArtToken, computerArtworkTile, loadArtworkImage, peekComputerArtUrl,
} from '../lib/artwork.js';
import { discNumber, durationTooltip, entrySearch, pluralCount, totalLengthText } from '../lib/computer-catalog.js';
import { COMPUTER_MISSING_TOOLTIP, COMPUTER_OFFLINE_TOOLTIP, isComputerShuffleScopeActive } from '../lib/computer-play.js';
import { attachCollectionDrag } from '../lib/computer-selection.js';
import { bindVideoResume } from './computer-video-resume.js';
import { mountComputerWindow } from './computer-window.js';
import { audioTableSort, mountComputerTable, trackColumns } from './computer-table.js';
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

export function offlineBadge(doc) {
  const badge = element(doc, 'span', 'computer-offline-badge', 'Not connected');
  badge.title = COMPUTER_OFFLINE_TOOLTIP;
  return badge;
}

export function folderIcon(doc, size) {
  const ns = 'http://www.w3.org/2000/svg';
  const svgNode = tag => doc.createElementNS?.(ns, tag) || doc.createElement(tag);
  const icon = svgNode('svg');
  icon.setAttribute('width', size);
  icon.setAttribute('height', size);
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = svgNode('path');
  path.setAttribute('d', 'M1 4a1 1 0 0 1 1-1h4l2 2h6a1 1 0 0 1 1 1v7H1Z');
  path.setAttribute('fill', 'currentColor');
  icon.append(path);
  return icon;
}

function coverOf(item, { large = false, coverSource } = {}) {
  const blockArt = 'artError' in item ? Boolean(item.artError) : Boolean(item.error);
  if (blockArt) return { source: '' };
  const folderSource = coverSource?.(item);
  if (folderSource != null) return { source: folderSource, folderArtKey: item.folder?.key ?? item.key };
  return { source: computerArtSource(item.artEntryId, { large }) || '' };
}

/** Changes when the picture a card shows for `item` has been forgotten. */
export function computerCoverToken(item, options) {
  const { source, folderArtKey } = coverOf(item, options);
  return source ? source + '|' + computerArtToken(source, { folderArtKey }) : '';
}

export function computerCover(doc, item, {
  priority = 10, loadImage = loadArtworkImage, poster = false, large = false, coverSource,
} = {}) {
  const tile = computerArtworkTile(doc, item.title);
  if (poster) tile.classList.add('computer-poster');
  const options = { large, coverSource };
  let token;
  let current;
  let pending;
  function release(picture) {
    if (!picture) return;
    picture.img.removeAttribute('src');
    picture.img.remove();
    picture.controller.abort();
  }
  function update(next) {
    const nextToken = computerCoverToken(next, options);
    if (token === nextToken) return;
    token = nextToken;
    release(pending);
    pending = null;
    const { source, folderArtKey } = coverOf(next, options);
    if (!source) {
      release(current);
      current = null;
      return;
    }
    const img = doc.createElement('img');
    img.draggable = false;
    img.alt = '';
    const controller = new AbortController();
    const { signal } = controller;
    const picture = { img, controller };
    const replacing = Boolean(current);
    const cachedUrl = !replacing && loadImage === loadArtworkImage
      ? peekComputerArtUrl(source, { folderArtKey, signal, image: img }) : '';
    if (cachedUrl) {
      img.decoding = 'sync';
      img.src = cachedUrl;
      img.classList.add('loaded');
      img.addEventListener('error', () => {
        if ((img.getAttribute('src') ?? img.src) !== cachedUrl) return;
        release(picture);
        if (current === picture) current = null;
      }, { once: true });
      tile.append(img);
      current = picture;
      return;
    }
    img.loading = replacing ? 'eager' : 'lazy';
    img.decoding = 'async';
    pending = picture;
    if (!replacing) tile.append(img);
    // Decode replacements offscreen while the old cover remains mounted.
    Promise.resolve().then(async () => {
      if (signal.aborted) return;
      try {
        await loadImage(img, source, { priority, signal, folderArtKey, requireConnected: !replacing });
        if (signal.aborted) return;
        pending = null;
        img.classList.add('loaded');
        if (replacing) tile.append(img);
        release(current);
        current = picture;
      } catch (error) {
        if (signal.aborted) return;
        pending = null;
        release(picture);
        if (error?.status === 404) {
          release(current);
          current = null;
        }
      }
    });
  }
  update(item);
  return { tile, update, dispose() {
    release(pending);
    release(current);
    pending = current = null;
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
    shuffleScope: album => ({ kind: 'album', key: `album:${album.key}` }),
    groupStar: album => album.tracks,
    ...options, label: 'Albums', eqTarget: album => containerTarget('music', album), sameItem: options.sameItem || sameAlbum,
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
  onOpen, onPlay, onResume, onDragStart, selected, multiSelected, playing, loadImage, windowOptions, label, describe, fileEntry, groupStar, shuffleScope, eqTarget, cardAction, offline, missing, coverSource,
  poster = false, large = false, cardClass = '', width = CARD_WIDTH, height = CARD_HEIGHT, artist, compact, overscan, controls, expanded, sameItem, starTitle,
}) {
  const doc = host.ownerDocument;
  const viewport = element(doc, 'div', `computer-viewport computer-album-scroll${cardClass ? ` ${cardClass}` : ''}`);
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', label);
  const space = element(doc, 'div', 'computer-grid-space');
  const cards = element(doc, 'div', 'computer-album-grid');
  space.append(cards);
  viewport.append(space);
  host.append(viewport);
  let items = [];
  const retainedCovers = new Map();
  const cardWidth = () => artist ? ARTIST_CARD_WIDTH : width;
  const stride = () => (artist ? ARTIST_CARD_HEIGHT : height) + CARD_GAP;
  if (poster) viewport.classList.add('computer-poster-scroll');
  if (artist) viewport.classList.add('computer-artist-albums');
  else viewport.style.setProperty?.('--computer-card-height', `${height}px`);

  function mark(card, item) {
    if (selected) card.setAttribute('aria-pressed', String(selected(item)));
    if (expanded) card.setAttribute('aria-expanded', String(expanded(item)));
    if (multiSelected) {
      const picked = Boolean(multiSelected(item));
      card.classList.toggle('is-multi-selected', picked);
      if (picked) card.setAttribute('aria-selected', 'true');
      else card.removeAttribute('aria-selected');
    }
    if (playing) {
      const active = Boolean(playing(item));
      card.classList.toggle('is-playing', active);
      if (active) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
    }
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
      const entry = fileEntry?.(item);
      const disconnected = !item.isFolder && offline?.(entry);
      const members = item.tracks || item.entries;
      const gone = missing && (entry ? missing(entry) : members?.length && members.every(missing));
      const offlineFolder = item.offline || item.folder?.offline || facts === 'Not connected';
      const error = disconnected ? COMPUTER_OFFLINE_TOOLTIP : gone ? COMPUTER_MISSING_TOOLTIP : item.error;
      const picture = disconnected ? { ...item, error, artError: 'artError' in item ? item.artError : item.error } : item;
      const pictureItem = (value) => !value.isFolder && offline?.(value.entry)
        ? { ...value, error: COMPUTER_OFFLINE_TOOLTIP, artError: 'artError' in value ? value.artError : value.error }
        : value;
      const card = element(doc, 'button', 'card computer-album-card');
      card.type = 'button';
      if (card.dataset) card.dataset.key = String(item.key ?? '');
      if (item.isFolder) {
        card.classList.add('is-folder-card');
        card.setAttribute('aria-label', ['Open folder ' + item.title, facts].filter(Boolean).join(', '));
        attachCollectionDrag(card, () => at.item.folder);
      } else if (onDragStart) {
        card.draggable = true;
        card.addEventListener('dragstart', (event) => onDragStart(event, at.item, at.index));
      } else {
        attachCollectionDrag(card, () => at.item);
      }
      card.style.height = artist ? 'var(--computer-artist-card-height)' : `${height}px`;
      card.title = error || item.path || [item.title, subtitle].filter(Boolean).join(' \u00b7 ');
      card.classList.toggle('has-error', Boolean(error || offlineFolder));
      // Not connected still asks for the picture (the app serves its cached copy); only the
      // item's own error keeps the initials tile.
      const artToken = computerCoverToken(picture, { large, coverSource });
      const cover = retainedCovers.get(item.key) || computerCover(doc, picture, { loadImage, poster, large, coverSource });
      retainedCovers.delete(item.key);
      cover.update(picture);
      const { tile } = cover;
      if (item.isFolder && !tile.querySelector?.('.computer-folder-emblem')) {
        const emblem = element(doc, 'span', 'computer-folder-emblem');
        emblem.setAttribute('aria-hidden', 'true');
        emblem.append(folderIcon(doc, 12), element(doc, 'span', '', 'Folder'));
        tile.append(emblem);
      }
      let ownsCover = true;
      let indicator;
      const dispose = () => {
        indicator?.dispose();
        if (ownsCover) cover.dispose();
      };
      const takeCover = () => {
        ownsCover = false;
        return cover;
      };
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
      title.title = disconnected || gone ? error : item.title;
      const caption = element(doc, 'span', 'computer-card-artist', subtitle);
      if (subtitle) caption.title = disconnected || gone ? error : subtitleTooltip || subtitle;
      body.append(title, caption);
      const foot = element(doc, 'span', badges ? 'computer-card-facts computer-badges' : 'computer-card-facts', facts);
      if (facts) foot.title = disconnected || gone ? error : factsTooltip || facts;
      if (offlineFolder) {
        const badge = offlineBadge(doc);
        badge.classList.add('is-compact');
        foot.replaceChildren(badge);
      }
      for (const badge of badges || []) {
        const label = element(doc, 'span', 'computer-badge', badge);
        label.title = disconnected || gone ? error : badge;
        foot.append(label);
      }
      body.append(foot);
      card.append(tile, body);
      if (shuffleScope?.(item)) indicator = bindShuffleIndicator(body, card, shuffleScope, () => at.item);
      mark(card, item);
      if (controls) card.setAttribute('aria-controls', controls);
      card.addEventListener('click', (event) => {
        if (!controls || (event.detail ?? 0) <= 1) onOpen(at.item, at.index, event);
      });
      if (onPlay) card.addEventListener('dblclick', () => onPlay(at.item, undefined, card));
      if (onPlay || controls) {
        card.addEventListener('keydown', (event) => {
          if (event.defaultPrevented || event.isComposing || event.key !== 'Enter') return;
          event.preventDefault();
          if (event.repeat) return;
          if (controls) onOpen(at.item, at.index, event);
          else onPlay(at.item, undefined, card);
        });
      }
      let updateEq;
      let star;
      const reindex = function (next) {
        at.index = next;
        at.item = this.item = items[next];
        if (card.dataset) card.dataset.key = String(at.item.key ?? '');
        const nextPicture = pictureItem(at.item);
        this.artToken = computerCoverToken(nextPicture, { large, coverSource });
        cover.update(nextPicture);
        mark(card, at.item);
        indicator?.sync();
        updateEq?.(eqTarget(at.item));
        star?.update(entry ? fileEntry(at.item) : groupStar(at.item), at.item.title);
      };
      const resumeHandler = onResume || onPlay;
      const action = cardAction?.(at, doc);
      if (entry) {
        const wrapper = element(doc, 'div', 'computer-file-card');
        star = computerFileStar(card, entry, item.title);
        if (starTitle) star.button.title = starTitle;
        wrapper.append(card, star.button);
        if (action) wrapper.append(action);
        if (eqTarget) updateEq = computerEqControl(wrapper, wrapper, eqTarget(item), 'card');
        const release = !disconnected && !gone && resumeHandler
          ? bindVideoResume(wrapper, entry, (options, target) => resumeHandler(at.item, options, target), { focus: card }) : null;
        return {
          node: wrapper, focusNode: card, key: item.key, item, artToken, takeCover, reindex,
          star: star.button, syncStar: star.sync,
          dispose() { release?.(); dispose?.(); },
        };
      }
      if (!action && !eqTarget && !groupStar) return { node: card, key: item.key, item, artToken, takeCover, dispose, reindex, indicator };
      const wrapper = element(doc, 'div', 'computer-file-card' + (action || item.isFolder ? ' computer-folder-card' : ''));
      wrapper.append(card);
      if (groupStar) {
        star = computerGroupStar(doc, groupStar(item), item.title);
        wrapper.append(star.button);
      }
      if (action) wrapper.append(action);
      if (eqTarget) updateEq = computerEqControl(wrapper, wrapper, eqTarget(item), 'card');
      return {
        node: wrapper, focusNode: card, key: item.key, item, artToken, takeCover, dispose, reindex,
        star: star?.button, syncStar: star?.sync, indicator,
      };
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
    // Reuse mounted cards, and transfer the cover when metadata requires a new card.
    update(next, top, restoreFocus, { reuse = false } = {}) {
      const previous = items;
      items = next;
      let indexOfRow;
      if (reuse && sameItem && previous.length) {
        const indices = new Map(next.map((item, index) => [item.key, index]));
        indexOfRow = (row) => {
          const index = indices.get(row.key);
          if (index == null) return -1;
          const nextItem = next[index];
          const nextPicture = !nextItem.isFolder && offline?.(nextItem.entry)
            ? { ...nextItem, error: COMPUTER_OFFLINE_TOOLTIP, artError: 'artError' in nextItem ? nextItem.artError : nextItem.error }
            : nextItem;
          const nextToken = computerCoverToken(nextPicture, { large, coverSource });
          if (sameItem(row.item, nextItem) && row.artToken === nextToken) return index;
          if (row.item.title === nextItem.title) {
            retainedCovers.set(row.key, row.takeCover());
          }
          return -1;
        };
      }
      try {
        windowed.update(items.length, top, restoreFocus, indexOfRow);
      } finally {
        for (const cover of retainedCovers.values()) cover.dispose();
        retainedCovers.clear();
      }
    },
    syncShuffle() { windowed.forEachRow(({ indicator }) => indicator?.sync()); },
    markSelection() { windowed.forEachRow(({ node, focusNode, item }) => mark(focusNode || node, item)); },
    markPlaying() { windowed.forEachRow(({ node, focusNode, item }) => mark(focusNode || node, item)); },
    markFavorites() { windowed.forEachRow(({ syncStar }) => syncStar?.()); },
    destroy() { windowed.destroy(); viewport.remove(); },
  };
}

export function onFolderSpaceDoubleClick(container, goUp) {
  container.addEventListener('dblclick', (event) => {
    if (event.defaultPrevented || (event.button != null && event.button !== 0)) return;
    const target = event.target;
    if (target !== container && target.closest?.(
      '.computer-album-page, .computer-viewport, .computer-grid-space, .computer-album-grid, .computer-file-grid-wrap, '
      + '.computer-folder-strip, .computer-folder-strip-shell, '
      + '.computer-detail-drop-region, .computer-album-hero, .computer-album-details',
    ) !== target) return;
    goUp(event);
  });
}

export function tagDetailActions(header, key, controls) {
  const actions = {
    ...controls,
    eq: [...header.children].find(control => control.className?.split(' ').includes('computer-eq')),
    sort: header.querySelector?.('.computer-file-sort-select'),
    direction: header.querySelector?.('.computer-file-sort-dir'),
  };
  for (const [name, control] of Object.entries(actions)) {
    if (control) control.dataset[key] = name;
  }
  return actions;
}

export function restoreDetailAction(page, key, action, bookmarkId) {
  if (!action) return false;
  const tag = action === 'sort' || action === 'layout' ? 'select' : 'button';
  let controls = page.querySelectorAll?.(tag);
  // Some lightweight DOM hosts expose selectors but return an empty list.
  if (!controls?.length) {
    controls = [];
    const pending = [...page.children];
    while (pending.length) {
      const node = pending.pop();
      if (node.tagName === tag.toUpperCase()) controls.push(node);
      else pending.push(...node.children);
    }
  }
  for (const control of controls) {
    if (control.dataset?.[key] !== action || control.dataset.bookmarkId !== bookmarkId || control.disabled) continue;
    for (let node = control; node; node = node.parentElement) {
      if (node.hidden) return false;
      if (node === page) break;
    }
    control.focus({ preventScroll: true });
    return true;
  }
  return false;
}

export function mountMusicHeroActions(region, controls, target, { play, shuffle, star }) {
  controls.append(...[play, shuffle, star].filter(Boolean));
  if (target) computerEqControl(region, controls, target);
  return tagDetailActions(controls, 'heroAction', { play, shuffle, star });
}

export function mountAlbumPage(host, album, {
  restorePageFocus,
  onBack, onPlay, currentId, technical, loadImage, windowOptions, restoreFocus, scrollTop, heroCover, saved, query = '', empty, offline, onOffline, missing, onMissing, fileView = 'list', mountFileGrid,
}) {
  const doc = host.ownerDocument;
  const page = element(doc, 'section', 'computer-album-page');
  page.setAttribute('aria-label', album.title);
  const back = element(doc, 'button', 'btn computer-album-back', 'Back');
  back.type = 'button';
  if (typeof onBack === 'function') {
    back.dataset.heroAction = 'back';
    back.addEventListener('click', onBack);
    onFolderSpaceDoubleClick(page, onBack);
  }
  const hero = element(doc, 'div', 'computer-album-hero');
  const cover = heroCover ?? computerCover(doc, album, { priority: 30, loadImage });
  cover.update(album);
  const { tile } = cover;
  const details = element(doc, 'div', 'computer-album-details');
  const actions = element(doc, 'div', 'computer-album-actions');
  const scope = { kind: 'album', key: `album:${album.key}`, label: `Album: ${album.title}` };
  const play = element(doc, 'button', 'btn btn-primary', 'Play');
  const shuffle = element(doc, 'button', 'btn computer-shuffle-btn', 'Shuffle');
  play.type = shuffle.type = 'button';
  let entries = album.tracks;
  play.addEventListener('click', () => onPlay(0, undefined, entries, play));
  shuffle.addEventListener('click', () => onPlay(Math.floor(Math.random() * entries.length), { shuffle: true }, entries, shuffle));
  function syncShuffle() {
    const active = isComputerShuffleScopeActive(scope);
    if (active) shuffle.classList?.add?.('is-active');
    else shuffle.classList?.remove?.('is-active');
    shuffle.setAttribute('aria-pressed', String(active));
    shuffle.title = active ? `Shuffling ${album.title}` : `Shuffle ${album.title}`;
  }
  syncShuffle();
  const star = computerGroupStar(doc, album.tracks, 'album');
  const dropRegion = onBack ? element(doc, 'div', 'computer-detail-drop-region') : hero;
  const heroActions = mountMusicHeroActions(dropRegion, actions, containerTarget('music', album), {
    play, shuffle, star: star.button,
  });
  const albumTitle = element(doc, 'h2', 'computer-detail-title', album.title);
  albumTitle.title = album.title;
  if (album.error) hero.title = album.error;
  if (album.error) albumTitle.classList.add('has-error');
  const facts = element(doc, 'div', 'computer-quiet', [
    album.year, album.genre, songCount(album.tracks.length), totalLengthText(album),
  ].filter(Boolean).join(' \u00b7 '));
  const tooltip = durationTooltip(album);
  if (tooltip) facts.title = tooltip;
  details.append(albumTitle);
  if (album.tracks.length && album.tracks.every(entry => offline?.(entry))) details.append(offlineBadge(doc));
  details.append(
    element(doc, 'div', 'computer-album-artist', album.artist),
    facts,
    element(doc, 'div', 'computer-album-format', album.format === 'Mixed' ? 'Mixed formats' : album.formatDetails),
    actions,
  );
  hero.append(tile, details);
  if (onBack) dropRegion.append(back, hero);
  page.append(dropRegion);
  host.append(page);

  const columns = trackColumns(album);
  const sort = audioTableSort(columns, () => screen.updateQuery(query), saved?.sort);
  const useThumbnails = (fileView === 'grid' || fileView === 'large') && typeof mountFileGrid === 'function';
  const table = useThumbnails
    ? mountFileGrid(page, {
      sortHost: actions, sortBefore: play,
      label: 'Album tracks', viewMode: fileView, isVideo: false, currentId, technical, loadImage, windowOptions, offline, onOffline, missing, onMissing,
      sortColumns: sort.columns, allowDefaultSort: true, defaultSortLabel: 'Track order',
      onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
      onPlay: (index, _entry, options, target) => onPlay(index, options, entries, target),
    })
    : mountComputerTable(page, {
      columns, onSort: sort.onSort, label: 'Album tracks', layout: 'tracks',
      onPlay: (index, _entry, options, target) => onPlay(index, options, entries, target), currentId, technical, windowOptions, offline, onOffline, missing, onMissing,
    });
  const firstDisc = album.tracks.length ? discNumber(album.tracks[0]) : 1;
  const showDiscs = album.tracks.some((entry) => discNumber(entry) !== firstDisc);
  const screen = {
    updateQuery(text, location) {
      query = text;
      const matches = entrySearch(text);
      entries = sort.apply(matches ? album.tracks.filter(matches) : album.tracks);
      play.disabled = shuffle.disabled = !entries.length;
      if (useThumbnails) {
        table.update(entries, sort.choice, location?.top,
          location && (location.key != null || location.anchorKey != null) ? location : null);
      } else {
        const rows = [];
        let lastDisc;
        entries.forEach((entry, index) => {
          const disc = discNumber(entry);
          if (showDiscs && sort.grouped && disc !== lastDisc) rows.push({ heading: `Disc ${disc}` });
          lastDisc = disc;
          rows.push({ entry, index });
        });
        table.update(rows, sort.choice, location?.top,
          location && (location.key != null || location.anchorKey != null) ? location : null);
      }
      screen.empty = entries.length ? '' : empty?.('songs') || '';
    },
    focus: () => back.focus(),
    viewport: table.viewport,
    sortChoice: () => sort.choice,
    position: table.position,
    captureAnchor: table.captureAnchor,
    focusedRow: table.focusedRow,
    location() {
      const row = table.focusedRow?.();
      const heroAction = page.contains(doc.activeElement) ? doc.activeElement?.dataset?.heroAction : undefined;
      return { top: table.position?.() ?? table.viewport.scrollTop, sort: sort.choice, heroAction, ...(row || null) };
    },
    revealEntry: table.revealEntry,
    markPlaying: table.markPlaying,
    syncShuffle,
    markFavorites() { star.sync(); table.markFavorites(); },
    heroActions,
    cover,
    destroy({ keepCover } = {}) {
      if (!keepCover) cover.dispose?.();
      table.destroy();
      page.remove();
    },
  };
  screen.updateQuery(query, { ...restoreFocus, top: scrollTop });
  if (useThumbnails) tagDetailActions(actions, 'heroAction', heroActions);
  if (restorePageFocus) restoreDetailAction(page, 'heroAction', saved?.heroAction);
  return screen;
}
