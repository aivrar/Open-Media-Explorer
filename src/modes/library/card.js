import { retireStationEq, stationEqControl } from './eq-pins.js';
import { closeEqQuickMenu } from '../../lib/eq-quick-menu.js';
import { getState, isFavorite, addFavorite, removeFavorite } from '../../lib/state.js';
import { isPlaceholderFavorite } from '../../lib/station-stream-addresses.js';
import { favoriteGroupsSnapshot } from '../../lib/favorite-groups.js';
import {
  buildCategoryButton, closeCategoryMenu, closeDetachedCategoryMenu, updateCategoryButton,
} from './card-category.js';
import {
  canonicalArtworkUrl, computerItemArtSource, getComputerArtEpoch, isArtworkRelayUrl, isStationImageSource,
  playlistCoverSourceFor, stationImageSourceFor,
} from '../../lib/artwork.js';
import { getSourceLabel } from '../../lib/sources.js';
import { el, setDescriptionReference } from './utils.js';
import { artworkInitials, initialsHue } from '../../lib/initials.js';
import { lastPlayedStationAddress, stationStreamLabel, streamTooltipLine } from '../../lib/played-streams.js';
import { isComputerItem, shownLicense } from '../../lib/item-model.js';
import { view, renderedIds, thumbHydration } from './state.js';
import { playlistBadgeName } from '../../lib/playlists.js';
import { mountPictureDropPreview } from './picture-drop.js';
import { didNotPlayNote } from '../../lib/did-not-play-view.js';
import {
  getThumbnailHydrationSignal, insertThumbImage, requestThumbnailHydration, THUMBNAIL_EAGER_CARD_COUNT,
} from './thumbnails.js';
import { streamFailoverStatus } from '../../lib/player.js';
import { COMPUTER_OFFLINE_TOOLTIP } from '../../lib/computer-play.js';
import { computerCardSubtitle, playLibraryItem } from './computer.js';
import { contentBadgeText } from '../../lib/content-rating.js';
import { ui } from './shell-refs.js';
import { mountedCard } from './favorite-reorder.js';

/* ============ "Did not play last time" mark ============ */

let troubleMarkCount = 0;

/** Give a card the small "Did not play last time" mark when its station is
 *  one of the user's own (did-not-play-view.js) and its last start did not
 *  play, or take it off. The mark sits on the picture, inside the card's
 *  button, so a click on it plays the station as always; its sentence is the
 *  tooltip and the button's accessible description. */
function setCardTroubleMark(card) {
  const item = card?.__item;
  if (!item || !card.__thumb) return;
  const text = didNotPlayNote(item);
  let mark = card.__trouble || null;
  if (!text) {
    if (!mark) return;
    mark.remove();
    card.__trouble = null;
    setDescriptionReference(card.__open, mark.getAttribute('id'), false);
    card.classList?.remove?.('has-trouble');
    return;
  }
  if (!mark) {
    troubleMarkCount += 1;
    mark = el('span', {
      className: 'card-trouble',
      text: '!',
      attrs: { role: 'img', id: `card-trouble-${troubleMarkCount}` },
    });
    card.__thumb.appendChild(mark);
    card.__trouble = mark;
    card.classList?.add?.('has-trouble');
  }
  if (mark.getAttribute('aria-label') !== text) {
    mark.setAttribute('aria-label', text);
    mark.setAttribute('title', text);
  }
  setDescriptionReference(card.__open, mark.getAttribute('id'), true);
}

/** Bring the marks of every mounted card in line with the stored results.
 *  Only the marks change; the cards and their pictures are left alone. */
export function syncDidNotPlayMarks() {
  if (!ui.resultsHost?.children) return;
  for (const card of ui.resultsHost.children) {
    if (card.dataset?.id) setCardTroubleMark(card);
  }
}

/* ============ Stream format and bitrate ============ */

/** Update the stream label in its own row and in the card's tooltip. */
function setCardStream(card) {
  const item = card?.__item;
  if (!item || !card.__meta) return;
  const quality = stationStreamLabel(item);
  const title = item.__computerOffline ? COMPUTER_OFFLINE_TOOLTIP : item.title || 'Untitled';
  if (card.__streamShown && card.__streamShown.quality === quality && card.__streamShown.title === title) return;
  card.__streamShown = { quality, title };
  const streamLine = streamTooltipLine(quality);
  card.__quality?.remove();
  card.__quality = quality
    ? el('span', { className: 'card-quality', text: quality, attrs: { title: streamLine } })
    : null;
  if (card.__quality) card.__meta.appendChild(card.__quality);
  const tooltip = item.__computerOffline ? title : [title, streamLine].filter(Boolean).join('\n');
  card.__open?.setAttribute?.('title', tooltip);
  card.__titleNode?.setAttribute?.('title', tooltip);
}

function setBackupBadge(card, status = streamFailoverStatus()) {
  const index = card.__item?.__contentHidden ? null : lastPlayedStationAddress(card.__item);
  const trying = status?.state === 'trying' && status.index > 1
    && !card.__item?.__contentHidden && status.itemId === card.dataset.id;
  const label = trying ? 'Trying backup ' + status.index + '/' + status.total + '...' : index > 0 ? 'Backup ' + index : '';
  if (card.__backupLabel === label || !card.__thumb) return;
  card.__backupLabel = label;
  card.__backupBadge?.remove();
  card.__backupBadge = null;
  if (label) {
    card.__backupBadge = el('span', { className: 'card-backup', text: label,
      attrs: { title: trying ? label : `The main address did not start; playing from backup ${index}` } });
    card.__thumb.appendChild(card.__backupBadge);
  }
}

export function refreshFailoverBadge(status) {
  const card = mountedCard(status?.itemId || view.currentId);
  if (card) setBackupBadge(card, status);
}

/** Bring mounted cards' stream labels in line with what is remembered. */
export function syncStreamLabels() {
  if (!ui.resultsHost?.children) return;
  for (const card of ui.resultsHost.children) {
    if (!card.dataset?.id) continue;
    setCardStream(card);
    setBackupBadge(card);
  }
}

/** What a card shows, apart from artwork (see artworkIdentity). */
function cardContentKey(item) {
  return JSON.stringify([
    isPlaceholderFavorite(item), item.title || '', item.originalTitle || '', item.source || '', item.type || '', item.year || '', item.country || '',
    item.source === 'playlist' ? playlistBadgeName(item) : '',
    item.license || '', item.content_rating || '', item.__contentHidden === true, Number(item.__revision) || 0,
    item.__computerMissing === true, item.__computerOffline === true, isComputerItem(item) ? computerCardSubtitle(item) : '',
  ]);
}

/** The provider artwork a card stands for. Session relay URLs are left out:
 *  hydration swaps an item's own thumbnail for a relay (and blanks it while
 *  it works), which the card already handles without being rebuilt. */
function artworkIdentity(item) {
  if (item?.__contentHidden === true) return '';
  if (isComputerItem(item)) {
    const source = computerItemArtSource(item);
    return source ? `${source}|${item._extra?.computer?.artVer || ''}|${getComputerArtEpoch()}` : '';
  }
  // The user's own station picture stands in for the provider artwork;
  // a playlist default cover applies when the item has no own artwork (or its
  // remote logo fails), so a cover change redraws affected cards.
  const station = stationImageSourceFor(item);
  if (station) return station;
  const provider = canonicalArtworkUrl(item?._extra?.artworkUrl) || canonicalArtworkUrl(item?.thumbnail);
  const cover = playlistCoverSourceFor(item);
  if (provider) return cover ? `${provider}|${cover}` : provider;
  return cover || '';
}

function rememberShown(card, item) {
  card.__shown = { item, key: cardContentKey(item), artwork: artworkIdentity(item) };
}

/** True when a mounted card no longer matches its item: a new title, type,
 *  rating, other shown text, or different artwork (for example after a
 *  favorite's metadata was saved again without a new __revision). */
function cardIsStale(card, item) {
  const shown = card.__shown;
  if (!shown) return false;
  if (shown.key !== cardContentKey(item)) return true;
  const artwork = artworkIdentity(item);
  if (artwork === shown.artwork) return false;
  // A station picture added, changed, removed or failed: redraw this card.
  if (isStationImageSource(artwork) || isStationImageSource(shown.artwork)) return true;
  if (!artwork) {
    // Still artwork: a session relay image (its provider URL is not always
    // kept), or one a saved favorite will fetch again (needsArtwork).
    if (isArtworkRelayUrl(item.thumbnail) || item._extra?.needsArtwork === true) return false;
    // A card shows an image only once its lookup has finished, so without
    // one this is the brief blank of a lookup still running: nothing to drop.
    // With one, the artwork is really gone: redraw to the initials tile.
    return Boolean(card.__thumb?.querySelector?.('img'));
  }
  // The card's own item found its artwork; the card has already shown it.
  if (!shown.artwork && shown.item === item) {
    shown.artwork = artwork;
    return false;
  }
  return true;
}

/** The control in a rebuilt card that does what `old` did in the old card. */
function matchingControl(card, old) {
  const direction = old.getAttribute?.('data-move');
  if (direction) return card.__orderControls?.__buttons?.[direction] || null;
  if (old.className?.startsWith?.('card-star')) return card.__star || null;
  if (old.className?.startsWith?.('card-category')) return card.__categoryButton || null;
  if (old.className?.startsWith?.('card-eq')) {
    const badge = card.querySelector('.card-eq');
    if (badge && !badge.hidden) return badge;
  }
  return card.children?.[0] || null;
}

/* ============ Favorites category button ============ */

/** Give each mounted Favorites card its category button (see
 *  card-category.js), named after its current category, and take it off cards
 *  shown anywhere else. Like the move buttons this runs in every view, because
 *  a card reused from Favorites (same item, same place) must lose it there.
 *  The button goes in before the move buttons and the star, matching the
 *  layout from left to right. */
export function syncFavoriteCategoryControls() {
  if (!ui.resultsHost?.children) return;
  const favorites = view.activeSource === 'favorites';
  const groups = favorites ? favoriteGroupsSnapshot() : null;
  for (const card of ui.resultsHost.children) {
    if (!card.dataset?.id) continue;
    let button = card.__categoryButton || null;
    if (!favorites) {
      if (button) {
        button.remove();
        card.__categoryButton = null;
        card.classList.remove('has-category-control');
      }
      continue;
    }
    const item = card.__item;
    if (!item) continue;
    if (!button) {
      button = buildCategoryButton(card, item);
      card.__categoryButton = button;
      const before = card.__orderControls || card.__star;
      if (before && typeof card.insertBefore === 'function') card.insertBefore(button, before);
      else card.appendChild(button);
      card.classList.add('has-category-control');
    }
    updateCategoryButton(button, item, groups);
  }
  closeDetachedCategoryMenu();
}

/* ============ Individual card ============ */

function retireCardArtwork(card) {
  retireStationEq(card);
  thumbHydration.observer?.unobserve?.(card);
  delete card.__thumbHydration;
  card.__artworkAbort?.abort();
}

/** Give the playing mark to the card for `id` (to none when `id` is null).
 *  Only the cards that carry the mark now and the one that gets it are
 *  touched, so a click or a new track does not walk every mounted card. */
export function markPlayingCard(id) {
  const host = ui.resultsHost;
  if (!host) return;
  let marked = false;
  for (const old of host.querySelectorAll?.('.card.is-playing') || []) {
    const keep = id != null && old.dataset?.id === id;
    old.classList.toggle('is-playing', keep);
    marked ||= keep;
  }
  if (id != null && !marked) mountedCard(id)?.classList.add('is-playing');
}

function setStarState(btn, fav) {
  const label = fav ? 'Remove from favorites' : 'Add to favorites';
  btn.classList.toggle('is-fav', fav);
  btn.setAttribute('aria-pressed', fav ? 'true' : 'false');
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

function toggleFav(item, btn) {
  if (isFavorite(item.id)) {
    if (removeFavorite(item.id) === false) return;
    setStarState(btn, false);
  } else {
    if (addFavorite(item) === false) return;
    setStarState(btn, true);
  }
}

/** Bring the stars on the mounted cards in line with saved favorites. */
export function syncCardStars() {
  if (!ui.resultsHost?.querySelectorAll) return;
  const saved = new Set(getState().favorites.map((f) => f.id));
  for (const card of ui.resultsHost.querySelectorAll('.card')) {
    const star = card.querySelector?.('.card-star');
    if (star) setStarState(star, saved.has(card.dataset.id));
  }
}

function sourceGlyph(type) {
  const map = {
    radio: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 12a7 7 0 0 1 7-7M5 16a3 3 0 0 1 3-3M19 12a7 7 0 0 0-7-7M19 16a3 3 0 0 0-3-3"/><circle cx="12" cy="18" r="2"/></svg>',
    tv: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="13" rx="2"/><path d="M8 21h8"/></svg>',
    video: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/></svg>',
    audio: '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>',
  };
  return map[type] || '<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="9"/></svg>';
}

// Reconciliation and incremental refresh use the same handlers as a new
// card. The detail panel and drag selection are owned by the grid.
export function createCardRenderer({ openDetail, reorder }) {
  const { selectFavoriteCard } = reorder;

  /** Rebuild just the mounted cards whose item changed, in place. The others
   *  (and their loaded artwork) are left alone, but take the current item
   *  object, so opening, playing, starring and moving always act on it (a
   *  replacement can differ only in data the card does not show, such as its
   *  stream URL). Returns a function that puts focus back on the matching
   *  control of a rebuilt card, to be called once the move buttons are synced,
   *  or null. */
  function refreshChangedCards(visible) {
    const host = ui.resultsHost;
    if (!host?.children || renderedIds.size === 0) return null;
    const canReplace = typeof host.insertBefore === 'function';
    const items = new Map(visible.map((item, index) => [item.id, { item, index }]));
    const focused = globalThis.document?.activeElement || null;
    let refocus = null;
    for (const card of [...host.children]) {
      const entry = items.get(card.dataset?.id);
      if (!entry) continue;
      if (card === reorder.draggedCard || !canReplace || !cardIsStale(card, entry.item)) {
        card.__item = entry.item;
        stationEqControl(card, card, entry.item);
        continue;
      }
      const fresh = renderCard(entry.item, { eagerArtwork: entry.index < THUMBNAIL_EAGER_CARD_COUNT });
      let held = null;
      for (let node = focused; node; node = node.parentNode) if (node === card) { held = focused; break; }
      retireCardArtwork(card);
      host.insertBefore(fresh, card);
      card.remove();
      if (held) refocus = () => matchingControl(fresh, held)?.focus?.({ preventScroll: true });
    }
    return refocus;
  }

  /** Bring the mounted cards in line with `visible` without rebuilding them:
   *  drop the cards no longer shown, create the missing ones, and move the rest
   *  into place (only the cards that are out of place move). Returns false,
   *  leaving the DOM untouched, when a full rebuild is needed instead. */
  function reconcileCardsInPlace(visible) {
    const host = ui.resultsHost;
    if (typeof host?.insertBefore !== 'function') return false;
    const wanted = new Map(visible.map((item) => [item.id, item]));
    const cards = [...host.children];
    if (cards.some((card) => !card.dataset?.id)) return false;
    const scroller = host.parentNode;
    const scrollTop = scroller?.scrollTop;
    const focused = globalThis.document?.activeElement;
    const mounted = new Map();
    for (const card of cards) {
      if (wanted.has(card.dataset.id)) {
        mounted.set(card.dataset.id, card);
        continue;
      }
      retireCardArtwork(card);
      card.remove();
      renderedIds.delete(card.dataset.id);
    }
    for (const [index, item] of visible.entries()) {
      let card = mounted.get(item.id);
      if (!card) {
        card = renderCard(item, { eagerArtwork: index < THUMBNAIL_EAGER_CARD_COUNT });
        renderedIds.add(item.id);
      }
      const current = host.children[index] || null;
      if (current === card) continue;
      if (card.parentNode === host && host.moveBefore) host.moveBefore(card, current);
      else host.insertBefore(card, current);
    }
    if (typeof scrollTop === 'number' && scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop;
    // Moving a node in the DOM drops its focus; put it back on the same control.
    if (focused?.isConnected && globalThis.document.activeElement !== focused) {
      focused.focus?.({ preventScroll: true });
    }
    return true;
  }

  function renderCard(item, opts = {}) {
    const sourceLabel = item.source === 'playlist' ? playlistBadgeName(item) : getSourceLabel(item.source);
    const needsUrl = isPlaceholderFavorite(item);
    const card = el('article', {
      className: 'card' + (needsUrl ? ' is-needs-url' : '') + (view.currentId === item.id ? ' is-playing' : '')
        + ((item.__computerMissing || item.__computerOffline) ? ' is-missing' : ''),
      attrs: {
        'data-id': item.id,
        ...(needsUrl && { 'data-needs-url': 'true' }),
        'data-revision': String(Number(item.__revision) || 0),
      },
    });
    const openButton = el('button', {
      className: 'card-open',
      attrs: {
        type: 'button',
        'aria-label': `Open ${item.title || 'Untitled'} from ${sourceLabel}${needsUrl ? ', needs URL' : ''}${item.__computerOffline ? ', not connected' : item.__computerMissing ? ', not found' : ''}`,
        // The whole name on hover anywhere on the card; on the card itself it
        // may end in an ellipsis.
        title: item.title || 'Untitled',
      },
      // card.__item, not `item`: a reused card is handed the current object.
      on: { click: (event) => {
        const current = card.__item || item;
        if (!selectFavoriteCard(event, current.id)) onCardClick(current, event);
      } },
    });
    card.__item = item;
    card.addEventListener('contextmenu', (event) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      const button = target.closest?.('button');
      if ((button && button !== openButton) || target.closest?.(
        '.card-eq, .computer-eq, .card-cat-btn, .card-fav-btn, .card-category, .card-order, input, textarea, select, a',
      )) return;
      event.preventDefault();
      closeEqQuickMenu();
      closeCategoryMenu({ restoreFocus: false });
      openDetail(card.__item, { focus: true });
    });

    const thumb = el('div', { className: 'card-thumb' });
    const placeholder = el('div', { className: 'placeholder' });
    const initials = artworkInitials(item.title);
    if (initials) {
      placeholder.classList.add('has-initials');
      placeholder.appendChild(el('div', {
        className: 'ph-initials',
        text: initials,
        attrs: { 'aria-hidden': 'true', style: `--ph-hue: ${initialsHue(item.title)}` },
      }));
    } else {
      placeholder.innerHTML = sourceGlyph(item.type);
    }
    placeholder.appendChild(el('div', { className: 'ph-label', text: sourceLabel }));
    thumb.appendChild(placeholder);
    const star = el('button', {
      className: 'card-star' + (isFavorite(item.id) ? ' is-fav' : ''),
      attrs: {
        title: isFavorite(item.id) ? 'Remove from favorites' : 'Add to favorites',
        'aria-label': isFavorite(item.id) ? 'Remove from favorites' : 'Add to favorites',
        'aria-pressed': isFavorite(item.id) ? 'true' : 'false',
      },
      on: { click: (e) => { e.stopPropagation(); toggleFav(card.__item || item, star); } },
      html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>',
    });
    const previewPending = mountPictureDropPreview(thumb, item);
    card.__artworkAbort = new AbortController();
    const artworkOptions = {
      eager: opts.eagerArtwork === true || previewPending,
      signal: AbortSignal.any([getThumbnailHydrationSignal(), card.__artworkAbort.signal]),
    };
    insertThumbImage(thumb, item, null, artworkOptions);
    const ratingLabel = contentBadgeText(item);
    if (ratingLabel && item.__contentHidden !== true) {
      thumb.appendChild(el('span', {
        className: 'content-rating-badge', text: ratingLabel,
        attrs: { 'aria-label': 'Content rating: Explicit or NSFW' },
      }));
    }
    requestThumbnailHydration(card, item, thumb, star, artworkOptions);
    openButton.appendChild(thumb);

    const body = el('div', { className: 'card-body' });
    const titleNode = body.appendChild(el('div', {
      className: 'card-title',
      text: item.title || 'Untitled',
      attrs: { title: item.title || 'Untitled' },
    }));
    const subtitle = isComputerItem(item) ? computerCardSubtitle(item) : '';
    if (subtitle) body.appendChild(el('div', { className: 'card-subtitle', text: subtitle, attrs: { title: item.__computerOffline ? COMPUTER_OFFLINE_TOOLTIP : subtitle } }));
    const meta = el('div', { className: 'card-meta' });
    meta.appendChild(el('span', {
      className: needsUrl ? 'source-badge card-needs-url' : 'source-badge',
      text: needsUrl ? 'Needs URL' : sourceLabel,
      attrs: { title: sourceLabel },
    }));
    const facts = el('span', { className: 'card-facts' });
    if (item.year) facts.appendChild(el('span', {
      className: 'card-year',
      text: String(item.year),
    }));
    if (item.country) facts.appendChild(el('span', {
      className: 'card-country',
      text: item.country,
    }));
    if (facts.childElementCount > 0) meta.appendChild(facts);
    const license = shownLicense(item);
    if (license) meta.appendChild(el('span', { className: 'card-license', text: license, attrs: { title: license } }));
    body.appendChild(meta);
    openButton.appendChild(body);
    card.appendChild(openButton);
    card.appendChild(star);
    stationEqControl(card, card, item);
    // Favorites "My order" move buttons go in before the star (see
    // syncFavoriteOrderControls), so the tab order matches what is seen.
    card.__star = star;
    card.__thumb = thumb;
    setBackupBadge(card);
    card.__open = openButton;
    card.__meta = meta;
    card.__titleNode = titleNode;
    setCardStream(card);
    setCardTroubleMark(card);
    rememberShown(card, item);
    return card;
  }

  function onCardClick(item, event) {
    if (isPlaceholderFavorite(item)) {
      openDetail(item, { focus: true, anchorCard: true, openerEvent: event });
      return;
    }
    if (!isComputerItem(item)) {
      view.currentId = item.id;
      markPlayingCard(item.id);
    }
    openDetail(item, { focus: true, anchorCard: true });
    if (item.__contentHidden === true) return;
    playLibraryItem(item).catch((err) => console.warn('play failed:', err));
  }

  return { renderCard, reconcileCardsInPlace, refreshChangedCards };
}
