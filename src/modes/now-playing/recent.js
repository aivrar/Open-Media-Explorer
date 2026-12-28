import { clearRecentPlays, getRecentPlays, RECENT_PLAYS_CLEAR_FAILED, recentPlayKey } from '../../lib/recent-plays.js';
import { isContentAllowed, showExplicitContent } from '../../lib/content-rating.js';
import { cueTimingFields } from '../../lib/cue-sheet.js';
import { isComputerItem } from '../../lib/item-model.js';
import { withFavoriteName } from '../../lib/favorite-names.js';
import { getSourceLabel } from '../../lib/sources.js';
import { computerArtSource, computerArtToken, STATION_IMAGE_CLASS } from '../../lib/artwork.js';
import { stationImagesSnapshot } from '../../lib/station-images.js';
import { artworkInitials, initialsHue } from '../../lib/initials.js';
import { isTabShown } from '../../lib/top-tabs.js';
import { NOW_PLAYING_TEXT, kindText } from './format.js';

export function mountRecentPlaysPanel(ctx, render) {
  const { deps, doc, make, append, listen, setText, stops, activeItem } = ctx;
  const empty = make('section', 'np-empty', { 'aria-labelledby': 'np-empty-title' });
  const libraryBtn = make('button', 'btn btn-primary np-empty-btn', { type: 'button' }, NOW_PLAYING_TEXT.openLibrary);
  const tunerBtn = make('button', 'btn np-empty-btn', { type: 'button' }, NOW_PLAYING_TEXT.openTuner);
  append(empty,
    make('h2', 'np-empty-title', { id: 'np-empty-title' }, NOW_PLAYING_TEXT.emptyTitle),
    make('p', 'np-empty-text', null, NOW_PLAYING_TEXT.emptyText),
    make('p', 'np-empty-text', null, NOW_PLAYING_TEXT.emptyHint),
    append(make('div', 'np-empty-actions'), libraryBtn, tunerBtn));

  const recent = make('section', 'np-recent', { 'aria-labelledby': 'np-recent-heading' });
  const recentClear = make('button', 'btn np-recent-clear', {
    type: 'button', 'aria-label': 'Clear recently played',
  }, 'Clear');
  const recentGrid = make('div', 'np-recent-grid');
  const recentStatus = make('div', 'np-recent-status', { role: 'status' });
  append(recent, append(make('div', 'np-recent-head'),
    make('h3', '', { id: 'np-recent-heading' }, 'Recently played'), recentClear), recentStatus, recentGrid);
  append(empty, recent);
  listen(recentClear, 'click', () => {
    if (!clearRecentPlays()) {
      setText(recentStatus, RECENT_PLAYS_CLEAR_FAILED);
      recentClear.focus();
      return;
    }
    libraryBtn.focus();
  });

  function recentItems() {
    const settings = deps.getSettings();
    const favorites = deps.getFavorites();
    const entries = [];
    for (const item of getRecentPlays({ settings })) {
      const favorite = !isComputerItem(item) && favorites.find(entry => entry.id === item.id);
      if (!isContentAllowed(favorite, settings) || (favorite?.isExplicit && !showExplicitContent(settings))) continue;
      entries.push({ item, favorite });
      if (entries.length === 8) break;
    }
    return entries;
  }
  const offline = (snapshot, folder) => snapshot?.folders?.some(row => row.id === folder && row.available === false);
  let recentEvents;
  let recentKey = '';
  let recentArtChange;
  let requestedPictures = false;
  let stopLibrary;
  stops.push(() => {
    recentEvents?.abort();
    stopLibrary?.();
  });

  async function replay(key) {
    // Recheck the filters and the live library at activation, even if the
    // library changed between drawing a card and receiving its click.
    const item = recentItems().find(entry => recentPlayKey(entry.item) === key)?.item;
    if (!item || ctx.destroyed || empty.hidden) return;
    setText(recentStatus, '');
    try {
      if (isComputerItem(item)) {
        const file = item._extra.computer;
        const snapshot = deps.getComputerLibrary?.();
        const live = snapshot?.items?.find(entry => entry.id === file.id);
        if (live?.offline || offline(snapshot, live?.folder || file.folder)) {
          setText(recentStatus, 'That folder is not connected.');
          deps.reportOfflineComputerFolder();
          return;
        }
        if (snapshot?.missingFiles?.has(file.id) || live?.missing || live?.error || (snapshot?.loaded && !live)) {
          setText(recentStatus, 'That file is unavailable.');
          deps.reportMissingComputerFile();
          return;
        }
        const cue = cueTimingFields(file);
        if (cue) return await deps.playComputerEntries([{ ...(live || file), ...cue }], 0);
        if (live) return await deps.playComputerEntries([live], 0);
      }
      await deps.playItem(item);
    } catch {
      if (!ctx.destroyed && !empty.hidden) setText(recentStatus, 'Could not start playback.');
    }
  }

  async function loadRecentImage(image, item, custom, signal) {
    const options = { signal, attempts: 1 };
    if (custom) {
      try {
        await deps.loadImage(image, custom, options);
        if (!signal.aborted) image.classList.add(STATION_IMAGE_CLASS, 'loaded');
        return;
      } catch {
        if (signal.aborted) return;
        image.classList.remove(STATION_IMAGE_CLASS, 'loaded');
      }
    }
    try {
      const file = item._extra?.computer;
      if (!file && item.thumbnail) await deps.resolveArtwork(item, { signal });
      if (signal.aborted) return;
      const source = file ? computerArtSource(file.id) : item.thumbnail;
      image.hidden = !source;
      if (source) await deps.loadImage(image, source, options);
    } catch {
      if (!signal.aborted) image.hidden = true;
    }
  }

  function recentCard(item, custom, disconnected, signal) {
    const file = item._extra?.computer;
    const card = make('button', 'card np-recent-card', { type: 'button' });
    const key = recentPlayKey(item);
    card.dataset.recentId = key;
    const art = make('span', 'np-recent-art', { 'aria-hidden': 'true' }, artworkInitials(item.title));
    art.style?.setProperty?.('--recent-hue', initialsHue(item.title));
    if (file?.has_cover || custom || item.thumbnail) {
      const image = make('img', '', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      image.addEventListener('error', () => {
        image.hidden = true;
        if (image.classList.contains(STATION_IMAGE_CLASS)) {
          image.classList.remove(STATION_IMAGE_CLASS, 'loaded');
          void loadRecentImage(image, item, '', signal);
        }
      }, { signal });
      append(art, image);
      // Cached Computer artwork needs a connected image and a control session.
      queueMicrotask(() => { if (!signal.aborted) void loadRecentImage(image, item, custom, signal); });
    }
    const source = getSourceLabel(item.source);
    const body = append(make('span', 'np-recent-body'),
      make('span', 'np-recent-title', null, item.title),
      make('span', 'np-recent-sub', null, item.subtitle || file?.cuePerformer || file?.artist || source),
      make('span', 'np-recent-meta', null, kindText(item) || source));
    if (disconnected) append(body, make('span', 'computer-offline-badge is-compact', null, 'Not connected'));
    card.addEventListener('click', () => replay(key), { signal });
    return append(card, art, body);
  }

  function syncRecent() {
    if (ctx.destroyed) return;
    const entries = empty.hidden ? [] : recentItems();
    const items = entries.map(entry => entry.item);
    const online = items.some(item => !isComputerItem(item));
    if (online && !requestedPictures && !stationImagesSnapshot().loaded) {
      requestedPictures = true;
      void deps.loadStationImages().catch(() => {});
    }
    // Look up pictures under the favorite's current and original names. Only
    // change the detached card copy, leaving replay and the saved item alone.
    const names = online && deps.favoriteNames();
    const pictures = entries.map(({ item, favorite }) => {
      if (isComputerItem(item)) return '';
      const shown = favorite ? withFavoriteName(favorite, names) : item;
      item.title = shown.title;
      item.thumbnail = shown.thumbnail || item.thumbnail;
      return deps.customSourceFor(shown);
    });
    const localCards = items.some(isComputerItem);
    const watchLibrary = localCards || isComputerItem(ctx.current);
    const snapshot = watchLibrary ? deps.getComputerLibrary?.() : null;
    if (watchLibrary && !stopLibrary && deps.subscribeComputerLibrary) {
      let lastArtGen = snapshot?.artGeneration ?? 0;
      stopLibrary = deps.subscribeComputerLibrary(next => {
        if (ctx.destroyed) return;
        const gen = next?.artGeneration ?? 0;
        const changed = lastArtGen !== gen;
        lastArtGen = gen;
        if (!empty.hidden) syncRecent();
        else if (changed && isComputerItem(activeItem())) render();
      });
    } else if (!watchLibrary && stopLibrary) {
      stopLibrary();
      stopLibrary = null;
    }
    recent.hidden = !items.length;
    const disconnected = items.map(item => {
      const file = item._extra?.computer;
      if (!file) return false;
      const live = snapshot?.items?.find(entry => entry.id === file.id);
      // These are detached copies. The library purges its artwork cache before
      // publishing, so a new load can use the same authenticated artwork route.
      if (live) file.has_cover = Boolean(live.has_cover || live.art);
      return Boolean(live?.offline || offline(snapshot, live?.folder || file.folder));
    });
    // Library polling and unrelated settings changes should leave focus and
    // lazy image requests alone when the visible cards haven't changed.
    const artChange = localCards ? snapshot?.artChange : null;
    const changed = artChange !== recentArtChange && items.some(item =>
      isComputerItem(item) && artChange?.ids?.has(item._extra.computer.id));
    recentArtChange = artChange;
    const key = items.length ? JSON.stringify([snapshot?.artGeneration, disconnected, pictures, items.map(item => {
      const file = item._extra?.computer;
      return [recentPlayKey(item), item.title, item.subtitle, kindText(item), item.source, item.thumbnail,
        file?.cuePerformer, file?.artist, file?.has_cover, file && computerArtToken(computerArtSource(file.id))];
    })]) : '';
    if (!changed && key === recentKey) return;
    recentKey = key;
    const focused = doc.activeElement?.dataset?.recentId;
    recentEvents?.abort();
    recentEvents = items.length ? new AbortController() : null;
    setText(recentStatus, '');
    const cards = items.map((item, i) => recentCard(item, pictures[i], disconnected[i], recentEvents.signal));
    recentGrid.replaceChildren(...cards);
    if (focused && !empty.hidden) (cards.find(card => card.dataset.recentId === focused) || libraryBtn).focus();
  }

  listen(libraryBtn, 'click', deps.openLibrary ?? (() => deps.openMode('library')));
  listen(tunerBtn, 'click', () => {
    if (!tunerBtn.hidden) deps.openMode('tuner');
  });
  function syncTabLinks() {
    tunerBtn.hidden = !isTabShown('tuner', deps.getSettings());
  }
  return { empty, libraryBtn, tunerBtn, syncRecent, syncTabLinks };
}
