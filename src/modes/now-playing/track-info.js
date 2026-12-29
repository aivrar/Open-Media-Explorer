import {
  describeComputerConversion, describeComputerShuffleScope, isComputerShuffle,
} from '../../lib/computer-play.js';
import { isComputerItem } from '../../lib/item-model.js';
import { closeCategoryMenu, toggleCategoryMenu } from '../library/card-category.js';
import { COPIED_SONG_LABEL, COPIED_MS, COPY_FAILED, COPY_SONG_LABEL } from '../../lib/copy-labels.js';
import { bestStreamAutoOn } from '../../lib/best-stream.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { NOW_PLAYING_TEXT, msToNextMinute, songView, announceable, shownItem, nowPlayingView } from './format.js';

const STAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
  + '</svg>';

/** Track heading, favorite and song actions, and the technical details below the meter. */
export function createTrackInfoController(ctx, render) {
  const { deps, doc, make, append, listen, setText, stops, activeItem, favorite, hidden } = ctx;
  let factsKey = '';
  let lastSong = deps.getNowPlaying?.()?.title || ''; // never announced on opening
  let tick = null;
  let copyTimer = null;
  let best = null;
  let bestFor = null; // { id, auto } the "Better stream" line was made for

  const shownCurrent = () => {
    const item = activeItem();
    return shownItem(item, favorite(item), deps.favoriteNames());
  };

  function view() {
    const item = activeItem();
    const web = isWebBookmarkItem(item);
    return nowPlayingView({
      item,
      favorite: favorite(item),
      names: deps.favoriteNames(),
      groups: item ? deps.favoriteGroups() : null,
      nowPlaying: deps.getNowPlaying(),
      part: item && !web ? deps.getCurrentPart(item.id) : null,
      levelling: item ? deps.getComputerLevellingDetails(item.id) : null,
      stream: item && !web ? deps.playedStream(item) : null,
      playedMs: item && !web ? deps.playClock.played(item.id) : null,
      playing: web ? Boolean(deps.getBrowserState?.()?.playing_audio) : deps.isPlaying(),
      technical: deps.getSettings().showTechnicalDetails === true,
    });
  }

  const kind = make('p', 'np-kind');
  const shuffleBadge = make('span', 'np-shuffle-badge', null, 'Shuffle');
  const title = make('h2', 'np-title', { id: 'np-title' });
  const fav = make('button', 'np-fav', { type: 'button', 'aria-pressed': 'false' });
  fav.innerHTML = STAR_SVG;
  const listBtn = make('button', 'btn np-lists-btn', {
    type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Add to Favorites category',
  }, '+ Category');
  listBtn.hidden = false;
  const category = make('p', 'np-category');
  const part = make('p', 'np-part');

  const song = make('section', 'np-song', { 'aria-labelledby': 'np-song-heading' });
  const songText = make('p', 'np-song-title');
  const songStarBtn = make('button', 'np-song-star', { type: 'button', 'aria-pressed': 'false' });
  songStarBtn.innerHTML = `${STAR_SVG}<span class="np-when-off" aria-hidden="true">Star song</span>`
    + '<span class="np-when-on" aria-hidden="true">Song starred</span>';
  songStarBtn.hidden = true;
  const copyBtn = make('button', 'btn np-copy', { type: 'button' }, COPY_SONG_LABEL);
  copyBtn.title = 'Copy playing song title to clipboard';
  const copyStatus = make('span', 'np-copy-status', { role: 'status' });
  // Says a new song once, politely; the visible line is not a live region,
  // so the tab opening or a title going away is never read out.
  const announcer = make('span', 'sr-only np-announce', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  append(song,
    make('h3', 'np-label', { id: 'np-song-heading' }, NOW_PLAYING_TEXT.songHeading),
    append(make('div', 'np-song-row'), songText,
      append(make('div', 'np-song-actions'), songStarBtn, copyBtn, copyStatus)),
    announcer);

  const details = make('section', 'np-details', { 'aria-labelledby': 'np-details-heading' });
  const facts = make('dl', 'np-facts');
  const convertedCopy = make('div', 'np-convert-badge', {
    title: NOW_PLAYING_TEXT.convertedBadgeTitle,
  });
  convertedCopy.title = NOW_PLAYING_TEXT.convertedBadgeTitle;
  const convertFrom = make('span', 'np-convert-from');
  const convertArrows = make('span', 'np-convert-arrows', { 'aria-hidden': 'true' });
  append(
    convertArrows,
    make('span', '', null, '\u203a'),
    make('span', '', null, '\u203a'),
    make('span', '', null, '\u203a'),
  );
  const convertTo = make('span', 'np-convert-to');
  append(convertedCopy, convertFrom, convertArrows, convertTo);
  convertedCopy.hidden = true;
  const bestHost = make('div', 'np-best');
  const detailsHeading = make('h3', 'np-label', { id: 'np-details-heading' }, NOW_PLAYING_TEXT.detailsHeading);
  append(details, detailsHeading, facts, convertedCopy, bestHost);

  const infoHeadMain = append(make('div', 'np-info-head-main'),
    append(make('div', 'np-kind-row'), kind, shuffleBadge),
    append(make('div', 'np-heading-row'), title, fav, listBtn),
    category,
    part);
  const infoHead = append(make('div', 'np-info-head'), infoHeadMain);

  /* -- The parts -- */
  function renderFavorite(isFavorite, categoryText = '') {
    const label = isFavorite ? NOW_PLAYING_TEXT.removeFavorite : NOW_PLAYING_TEXT.addFavorite;
    fav.setAttribute('aria-pressed', isFavorite ? 'true' : 'false');
    fav.setAttribute('aria-label', label);
    fav.title = label;
    fav.classList.toggle('is-fav', isFavorite);
    listBtn.hidden = false;
    if (isFavorite && categoryText) {
      setText(listBtn, `Categories: ${categoryText}`);
      listBtn.title = `Favorites categories: ${categoryText}`;
    } else if (isFavorite) {
      setText(listBtn, 'Categories');
      listBtn.title = 'Choose Favorites categories';
    } else {
      setText(listBtn, '+ Category');
      listBtn.title = 'Add to Favorites and choose a category';
    }
  }

  let copyRequest = 0;
  let copyItem;
  let copyTitle;
  function resetCopy() {
    copyRequest++;
    if (copyTimer !== null) deps.clearTimer(copyTimer);
    copyTimer = null;
    setText(copyBtn, COPY_SONG_LABEL);
    setText(copyStatus, '');
  }

  function renderSong(songPart) {
    if (copyItem !== ctx.current?.id || copyTitle !== songPart.title) {
      copyItem = ctx.current?.id;
      copyTitle = songPart.title;
      resetCopy();
    }
    song.hidden = !songPart.show;
    setText(songText, songPart.text);
    songText.classList.toggle('is-none', !songPart.title);
    copyBtn.hidden = !songPart.title;
    if (!songPart.title) setText(copyStatus, '');
    if (songPart.title && songPart.title !== lastSong) {
      lastSong = songPart.title;
      // A station that sends its own name between songs is shown, not read out.
      if (announceable(songPart.title, shownCurrent())) setText(announcer, `Now playing: ${songPart.title}`);
    }
    songStar?.sync();
  }

  function renderFacts(rows) {
    const showConverted = Boolean(
      isComputerItem(ctx.current)
      && deps.getSettings().showTechnicalDetails === true
      && deps.isComputerPlaybackConverted(ctx.current.id),
    );
    convertedCopy.hidden = !showConverted;
    if (showConverted) {
      const compId = ctx.current._extra?.computer?.id;
      const libEntry = compId ? deps.getComputerLibrary?.()?.items?.find?.((entry) => entry.id === compId) || null : null;
      const activeAudioTrack = typeof deps.getActiveAudioTrack === 'function'
        ? deps.getActiveAudioTrack(ctx.current.id)
        : (libEntry?.audio_tracks?.find?.((track) => track?.selected)
          || libEntry?.audio_tracks?.find?.((track) => track?.default)
          || null);
      const conversion = describeComputerConversion(ctx.current, { activeAudioTrack, entry: libEntry });
      setText(convertFrom, conversion.from);
      setText(convertTo, conversion.to);
      convertedCopy.title = conversion.title;
      convertedCopy.setAttribute('title', conversion.title);
      convertedCopy.setAttribute('aria-label', conversion.ariaLabel);
      convertedCopy.classList.toggle('is-paused', !deps.isPlaying());
    }
    const key = JSON.stringify(rows);
    if (key === factsKey) return;
    factsKey = key;
    facts.replaceChildren();
    for (const [label, value, tooltip] of rows) {
      const detail = make('dd', '', tooltip ? { title: tooltip } : null, value);
      append(facts, append(make('div', 'np-fact'), make('dt', '', null, label), detail));
    }
  }

  function syncBest(item) {
    const id = item?.id || '';
    const auto = bestStreamAutoOn(deps.getSettings?.() || {});
    if (bestFor && bestFor.id === id && bestFor.auto === auto) return;
    best?.destroy?.();
    best = null;
    bestHost.replaceChildren();
    bestFor = { id, auto };
    if (!item || isComputerItem(item) || isWebBookmarkItem(item)) return;
    // Its "Use the station's own stream" button removes itself: focus then
    // moves to the favorite star beside the name (this tab has no panel).
    best = deps.bestStream(item, { focusAfterUse: () => fav }) || null;
    if (best?.node) bestHost.appendChild(best.node);
  }

  function clearTick() {
    if (tick !== null) deps.clearTimer(tick);
    tick = null;
  }

  // One timer, only while the clock counts (the media really advances) and
  // the window is shown: it moves the "Playing for" line on when its minute
  // changes. Buffering stops the clock, and with it this timer.
  function syncTick() {
    clearTick();
    if (ctx.destroyed || !ctx.current || isComputerItem(ctx.current) || hidden()) return;
    if (!deps.playClock.running || deps.playClock.itemId !== ctx.current.id) return;
    const played = deps.playClock.played(ctx.current.id);
    tick = deps.setTimer(() => {
      tick = null;
      if (ctx.destroyed) return;
      renderFacts(view().rows || []);
      syncTick();
    }, msToNextMinute(played ?? 0) + 50);
  }

  function focusPlaybackControl(item) {
    const focus = () => {
      const play = doc.getElementById?.('player-play');
      const available = play && !play.disabled && !play.hidden && !play.closest?.('[hidden], [inert]')
        && play.checkVisibility?.({ visibilityProperty: true }) !== false;
      (available ? play : fav).focus();
    };
    // current-item can fire just before setMeta enables the player bar.
    if (!doc.getElementById?.('player-play')?.disabled) return focus();
    const active = doc.activeElement;
    queueMicrotask(() => {
      if (!ctx.destroyed && ctx.current === item && doc.activeElement === active) focus();
    });
  }

  function syncShuffleBadge() {
    const show = isComputerItem(ctx.current) && ctx.current._extra?.computer?.kind !== 'Audiobook' && isComputerShuffle();
    shuffleBadge.hidden = !show;
    if (!show) return;
    const scope = describeComputerShuffleScope();
    const label = scope.label ? `Shuffling \u00b7 ${scope.label}` : 'Shuffling';
    setText(shuffleBadge, label);
    shuffleBadge.title = scope.label ? `Shuffle on: ${scope.label}` : 'Shuffle on';
  }

  function renderHeading(item, v, focusWasInEmpty) {
    setText(kind, v.kind);
    kind.hidden = !v.kind;
    setText(title, v.name);
    const standalone = !v.favorite && v.category;
    setText(category, standalone ? 'Category: ' + standalone : '');
    category.hidden = !standalone;
    renderFavorite(v.favorite, v.category);
    if (focusWasInEmpty) focusPlaybackControl(item);
  }

  function renderDetails(item, v) {
    renderSong(v.song);
    setText(detailsHeading, isComputerItem(item) ? 'File details' : isWebBookmarkItem(item) ? 'Web details' : NOW_PLAYING_TEXT.detailsHeading);
    renderFacts(v.rows);
  }

  function clearSong() {
    if (copyItem || copyTitle) resetCopy();
    copyItem = copyTitle = null;
  }

  /* -- Controls -- */
  function changeFavorite(item, toggle) {
    const change = () => {
      if (deps.isFavorite(item.id)) {
        if (toggle) deps.removeFavorite(item.id);
      } else deps.addFavorite(item);
      if (!ctx.destroyed) render();
      return deps.isFavorite(item.id);
    };
    if (isComputerItem(item)) return deps.withComputerStars(change);
    return change();
  }

  listen(listBtn, 'click', () => {
    const item = activeItem();
    if (!item) return;
    toggleCategoryMenu(listBtn, null, item, {
      ensureFavorite: () => changeFavorite(item, false),
    });
  });
  listen(fav, 'click', () => {
    const item = activeItem();
    if (!item) return;
    void changeFavorite(item, true);
  });
  listen(copyBtn, 'click', async () => {
    const text = songView(deps.getCurrentItem(), deps.getNowPlaying()).title;
    if (!text) return;
    resetCopy();
    const request = copyRequest;
    try {
      if (typeof deps.clipboard?.writeText !== 'function') throw new Error('unavailable');
      await deps.clipboard.writeText(text);
    } catch (_) {
      if (!ctx.destroyed && request === copyRequest) setText(copyStatus, COPY_FAILED);
      return;
    }
    if (ctx.destroyed || request !== copyRequest) return;
    setText(copyBtn, COPIED_SONG_LABEL);
    setText(copyStatus, COPIED_SONG_LABEL);
    if (copyTimer !== null) deps.clearTimer(copyTimer);
    copyTimer = deps.setTimer(() => {
      copyTimer = null;
      if (ctx.destroyed) return;
      setText(copyBtn, COPY_SONG_LABEL);
      if (copyStatus.textContent === COPIED_SONG_LABEL) setText(copyStatus, '');
    }, COPIED_MS);
  });

  let songStar;
  function mount() {
    // The star for the song: the player bar's own rules (song-star.js), so it
    // shows only when what is announced looks like a song.
    songStar = deps.bindSongStar({
      button: songStarBtn,
      songLabels: true,
      starred: deps.starred,
      getNowPlaying: deps.getNowPlaying,
      getCurrentItem: shownCurrent,
      subscribe: deps.subscribe,
    });
    stops.push(() => songStar?.destroy?.());
  }

  function destroy() {
    closeCategoryMenu({ restoreFocus: false });
    clearTick();
    if (copyTimer !== null) deps.clearTimer(copyTimer);
    copyTimer = null;
    best?.destroy?.();
    best = null;
  }

  return {
    parts: {
      infoHead, title, kind, shuffleBadge, category, listBtn, fav, song, songText, songStarBtn, copyBtn, copyStatus,
      announcer, part, details, detailsHeading, facts, convertedCopy, convertFrom, convertArrows, convertTo, bestHost,
    },
    mount, view, renderHeading, renderDetails, clearSong, syncShuffleBadge, syncBest, syncTick, destroy,
    refreshFacts() { renderFacts(view().rows || []); },
    clearFacts() {
      renderFacts([]);
      clearTick();
    },
    get timerPending() { return tick !== null || copyTimer !== null; },
  };
}
