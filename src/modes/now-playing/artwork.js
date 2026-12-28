import { normalizeNowPlayingBackgroundBlur, nowPlayingBlurPercent } from '../../lib/state.js';
import { isMpvPlaybackActive } from '../../lib/mpv-playback.js';
import { stationLocation, PLAYER_LOCATE_LABEL } from '../../lib/player-locate.js';
import { isComputerItem } from '../../lib/item-model.js';
import {
  computerItemArtKey, computerItemArtSource, createComputerArtworkSwap, invalidateExpiredArtwork, isArtworkRelayUrl,
  STATION_IMAGE_CLASS,
} from '../../lib/artwork.js';
import { isTabShown } from '../../lib/top-tabs.js';
import { parseRadioSongQuery } from '../../lib/song-artwork.js';
import { isWebBookmarkItem, webItemUrl } from '../../lib/browser-client.js';
import {
  backgroundHasVisualizer, nowPlayingDisplay, nowPlayingLevelOpacity, nowPlayingVisualizerWanted,
} from '../../lib/now-playing-background.js';
import {
  TUNER_BACKGROUND_RELEASED, tunerBackgroundAllowsPlayback, tunerBackgroundWanted,
} from '../../lib/tuner-background.js';
import {
  NOW_PLAYING_MODE, NOW_PLAYING_ART_PRIORITY, NOW_PLAYING_ART_TEXT, songCoverApplies, songView, announceable,
  shownItem,
} from './format.js';

const chevronSvg = (points) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + `<polyline points="${points}"/></svg>`;

export function createArtworkController(ctx, { root, layout, infoHead, details, npOptions }) {
  const { deps, doc, make, append, listen, setText, stops, reducedMotion, favorite } = ctx;
  const tint = make('div', 'np-tint', { 'aria-hidden': 'true' });
  tint.hidden = true;
  const backdrop = make('div', 'np-backdrop', { 'aria-hidden': 'true' });
  const backdropImg = make('img', 'np-backdrop-img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  backdrop.hidden = true;
  append(backdrop, backdropImg);
  const scrim = make('div', 'np-scrim', { 'aria-hidden': 'true' });

  const art = make('div', 'np-art', { id: 'np-art' });
  const artInitials = make('span', 'np-art-initials', { 'aria-hidden': 'true' });
  const artImg = make('img', 'np-art-img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  const artFade = make('img', 'np-art-fade', { alt: '', 'aria-hidden': 'true', decoding: 'async', referrerpolicy: 'no-referrer' });
  artFade.hidden = true;
  // Shown only for a file with more than one embedded picture: quiet arrows and a counter
  // that appear on hover or keyboard focus.
  const artPrev = make('button', 'np-art-nav np-art-prev', {
    id: 'np-art-prev', type: 'button', 'aria-label': NOW_PLAYING_ART_TEXT.previous, title: NOW_PLAYING_ART_TEXT.previous,
  });
  artPrev.innerHTML = chevronSvg('15 5 8 12 15 19');
  const artNext = make('button', 'np-art-nav np-art-next', {
    id: 'np-art-next', type: 'button', 'aria-label': NOW_PLAYING_ART_TEXT.next, title: NOW_PLAYING_ART_TEXT.next,
  });
  artNext.innerHTML = chevronSvg('9 5 16 12 9 19');
  const artCounter = make('span', 'np-art-counter', { 'aria-live': 'polite' });
  artPrev.hidden = true;
  artNext.hidden = true;
  artCounter.hidden = true;
  const artLocate = make('button', 'np-art-locate', { type: 'button' });
  append(art, artInitials, artImg, artFade, artLocate, artPrev, artNext, artCounter);

  function syncArtLocate() {
    const item = deps.getCurrentItem();
    const label = deps.isBrowserLeadingBar?.() ? '' : isComputerItem(item)
      ? (!item._extra?.computer?.ephemeral && isTabShown('computer', deps.getSettings()) ? PLAYER_LOCATE_LABEL : '')
      : stationLocation(item, deps.isFavorite)?.label;
    artLocate.hidden = !label || !deps.locatePlaying;
    artLocate.title = label || '';
    artLocate.setAttribute('aria-label', label || '');
  }
  let artPress;
  let artDragged;
  listen(artLocate, 'pointerdown', event => {
    artPress = [event.clientX, event.clientY];
    artDragged = false;
  });
  const movedArt = event => artPress && Math.hypot(event.clientX - artPress[0], event.clientY - artPress[1]) > 5;
  listen(artLocate, 'pointermove', event => { if (event.buttons && movedArt(event)) artDragged = true; });
  listen(artLocate, 'click', event => {
    const dragged = event.detail > 0 && (artDragged || movedArt(event));
    artPress = null;
    if (dragged || event.defaultPrevented) return;
    syncArtLocate();
    if (!artLocate.hidden) deps.locatePlaying(deps.getCurrentItem());
  });

  const songArtBox = make('div', 'np-song-art');
  songArtBox.hidden = true;
  const songArtImg = make('img', 'np-song-art-img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  const songArtFade = make('img', 'np-art-fade np-song-art-fade', { alt: '', 'aria-hidden': 'true', decoding: 'async', referrerpolicy: 'no-referrer' });
  songArtFade.hidden = true;
  append(songArtBox, songArtImg, songArtFade);
  append(infoHead, songArtBox);

  let picture = { key: '', abort: null };
  /* -- The picture -- */
  let artFx = null;
  let fxGeneration = 0;
  const artPlaybackActive = () => deps.isPlaying() || deps.isBrowserPlaying?.() === true;
  const artPlaybackSilent = () => deps.isPlaying() && deps.isSilent();

  function clearArtFx() {
    ++fxGeneration;
    artFx?.destroy();
    artFx = null;
  }
  stops.push(clearArtFx);

  function syncArtFx() {
    const saved = deps.getSettings();
    const strength = npOptions.sliderValue('nowPlayingArtFxStrength');
    const settings = strength === undefined ? saved : { ...saved, nowPlayingArtFxStrength: strength };
    if (ctx.destroyed || !settings?.nowPlayingArtFx || settings.nowPlayingArtFx === 'off'
        || settings.nowPlayingArtFxStrength === 0) {
      if (artFx || fxGeneration) clearArtFx();
      return;
    }
    const generation = ++fxGeneration;
    if (layout.hidden || !artImg.classList.contains('loaded') || !artImg.complete || !artImg.naturalWidth) {
      artFx?.hide();
      return;
    }
    if (artFx) {
      artFx.update(settings);
      return;
    }
    import('../now-playing-art-fx.js').then(({ createArtFx }) => {
      if (ctx.destroyed || generation !== fxGeneration) return;
      artFx = createArtFx({ art, hero: layout, image: artImg, doc, win: deps.win, signal: deps.signal,
        isPlaying: artPlaybackActive, isSilent: artPlaybackSilent, reducedMotion });
      artFx.update(settings);
    }).catch(() => {
      // An optional shader failure leaves the decoded picture in place.
      if (generation === fxGeneration) clearArtFx();
    });
  }

  function syncArtAspect(image = artImg) {
    const w = Number(image.naturalWidth) || 0;
    const h = Number(image.naturalHeight) || 0;
    if (w > 0 && h > 0) {
      artImg.setAttribute('data-aspect', w >= h ? 'wide' : 'tall');
    } else {
      artImg.removeAttribute('data-aspect');
    }
  }

  let artFadeTimer = null;
  function clearArtFade() {
    if (artFadeTimer !== null) {
      deps.clearTimer(artFadeTimer);
      artFadeTimer = null;
    }
    artFade.classList.remove('is-fading', STATION_IMAGE_CLASS);
    artFade.removeAttribute('src');
    artFade.removeAttribute('data-aspect');
    artFade.hidden = true;
  }
  listen(artFade, 'animationend', clearArtFade);

  let songArtFadeTimer = null;
  function clearSideFade() {
    if (songArtFadeTimer !== null) deps.clearTimer(songArtFadeTimer);
    songArtFadeTimer = null;
    songArtFade.classList.remove('is-fading');
    songArtFade.hidden = true;
    songArtFade.removeAttribute('src');
  }
  listen(songArtFade, 'animationend', clearSideFade);

  function clearSideSongArt() {
    clearSideFade();
    songArtBox.classList.remove('is-entering');
    songArtBox.hidden = true;
    songArtImg.removeAttribute('src');
    infoHead.classList.remove('has-song-art');
  }

  function showSideSongArt(url) {
    if (!url) return clearSideSongArt();
    const previous = songArtImg.getAttribute('src');
    const entering = songArtBox.hidden || !previous;
    if (!entering && previous === url) return;
    clearSideFade();
    songArtBox.classList.remove('is-entering');
    const animate = !reducedMotion();
    if (!entering && animate) {
      songArtFade.setAttribute('src', previous);
      songArtFade.hidden = false;
      void songArtFade.offsetWidth;
      songArtFade.classList.add('is-fading');
      songArtFadeTimer = deps.setTimer(clearSideFade, 360);
    }
    songArtImg.setAttribute('src', url);
    songArtBox.hidden = false;
    infoHead.classList.add('has-song-art');
    if (entering && animate) {
      void songArtBox.offsetWidth;
      songArtBox.classList.add('is-entering');
    }
  }

  function crossfadeArtFrom(prevUrl, wasStationImage, prevAspect, nextUrl) {
    clearArtFade();
    if (!prevUrl || prevUrl === nextUrl || reducedMotion()) return;
    artFade.setAttribute('src', prevUrl);
    artFade.classList.toggle(STATION_IMAGE_CLASS, wasStationImage);
    if (prevAspect) artFade.setAttribute('data-aspect', prevAspect);
    else artFade.removeAttribute('data-aspect');
    artFade.hidden = false;
    void artFade.offsetWidth;
    artFade.classList.add('is-fading');
    artFadeTimer = deps.setTimer(clearArtFade, 360);
  }

  function clearPicture() {
    clearArtFx();
    clearArtFade();
    clearSideSongArt();
    artImg.onload = null;
    artImg.onerror = null;
    artImg.removeAttribute('src');
    artImg.removeAttribute('data-aspect');
    artImg.classList.remove('loaded', STATION_IMAGE_CLASS);
    backdropImg.removeAttribute('src');
    backdrop.hidden = true;
    root.classList.remove('has-picture');
    syncBackdropLayers();
  }

  // The user's own station picture first, then the item's relay artwork,
  // resolved when needed (the same request the player bar makes). A picture
  // of the user's that will not load is marked failed by artwork.js, and the
  // station-pictures change below starts this again without it.
  async function loadPicture(item, shown, signal, image) {
    const options = { signal, requireConnected: image === artImg, priority: NOW_PLAYING_ART_PRIORITY };
    const custom = deps.customSourceFor(shown);
    if (custom) {
      try {
        await deps.loadImage(image, custom, options);
        return image.getAttribute('src') || '';
      } catch (error) {
        if (signal.aborted || error?.name === 'AbortError') throw error;
      }
    }
    const loadPlaylistCover = async () => {
      const cover = deps.playlistCoverSourceFor?.(shown) || '';
      if (!cover || signal.aborted) return '';
      await deps.loadImage(image, cover, options);
      return image.getAttribute('src') || '';
    };
    // Without this tab's signal: the player bar may wait on the same shared
    // lookup, and leaving the tab must not cancel it for the bar.
    if (!isArtworkRelayUrl(item.thumbnail)) {
      try {
        await deps.resolveArtwork(item, { priority: NOW_PLAYING_ART_PRIORITY });
      } catch (error) {
        if (signal.aborted || error?.name === 'AbortError') throw error;
        return loadPlaylistCover();
      }
    }
    if (signal.aborted) return '';
    const own = isArtworkRelayUrl(item.thumbnail) ? item.thumbnail.trim() : '';
    if (!own) return loadPlaylistCover();
    try {
      await deps.loadImage(image, own, options);
      return own;
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') throw error;
      if (invalidateExpiredArtwork(item)) {
        try {
          await deps.resolveArtwork(item, { priority: NOW_PLAYING_ART_PRIORITY });
          if (signal.aborted) return '';
          const retryOwn = isArtworkRelayUrl(item.thumbnail) ? item.thumbnail.trim() : '';
          if (retryOwn) {
            await deps.loadImage(image, retryOwn, options);
            return retryOwn;
          }
        } catch (retryError) {
          if (signal.aborted || retryError?.name === 'AbortError') throw retryError;
        }
      }
      const coverUrl = await loadPlaylistCover().catch(() => '');
      if (coverUrl) return coverUrl;
      throw error;
    }
  }

  // What the picture depends on: the item, the user's own picture, the
  // item's relay artwork, and any playlist default cover.
  function pictureKey(item, shown) {
    if (!item) return '';
    // The user's picture wins; one that fails is dropped by artwork.js, which
    // changes this key, so the relay artwork matters only without it.
    const custom = deps.customSourceFor(shown) || '';
    const cover = !custom ? (deps.playlistCoverSourceFor?.(shown) || '') : '';
    const own = !custom
      ? (isWebBookmarkItem(item)
        ? String(item._extra?.rawArtwork || item._extra?.artworkUrl || item.thumbnail || webItemUrl(item) || '').trim()
        : (isArtworkRelayUrl(item.thumbnail) ? String(item.thumbnail || '').trim() : ''))
      : '';
    return `${item.id}\u0000${songCoverApplies(item)}\u0000${custom}\u0000${own}\u0000${cover}`;
  }

  function showPicture(url, image = artImg) {
    syncArtAspect(image);
    if (!artImg.complete || !artImg.getAttribute('data-aspect')) {
      artImg.onload = () => {
        if (!ctx.destroyed && artImg.classList.contains('loaded')) {
          syncArtAspect();
          void syncArtFx();
        }
      };
    } else {
      artImg.onload = null;
    }
    artImg.classList.add('loaded');
    void syncArtFx();
    backdropImg.setAttribute('src', url);
    backdrop.hidden = false;
    root.classList.add('has-picture');
    syncBackdropLayers();
  }

  // Which embedded picture of the playing file is shown. `base` is the file's picture key;
  // a new file (or none) starts again at the first picture.
  const artCycle = { base: '', count: 1, index: 0, item: null };
  function syncArtNav() {
    const many = Boolean(artCycle.base) && artCycle.count > 1;
    artPrev.hidden = !many;
    artNext.hidden = !many;
    artCounter.hidden = !many;
    art.classList.toggle('has-art-nav', many);
    setText(artCounter, many ? NOW_PLAYING_ART_TEXT.counter(artCycle.index, artCycle.count) : '');
  }
  function resetArtCycle(base = '', item = null) {
    artCycle.item = item;
    if (artCycle.base === base) return;
    artCycle.base = base;
    artCycle.count = 1;
    artCycle.index = 0;
    syncArtNav();
  }
  function artCycleKey(index = artCycle.index) {
    return index ? `${artCycle.base}#${index}` : artCycle.base;
  }
  function stepArt(delta) {
    if (!artCycle.base || artCycle.count < 2 || !artCycle.item) return;
    artCycle.index = (artCycle.index + delta + artCycle.count) % artCycle.count;
    syncArtNav();
    syncPicture(artCycle.item);
  }

  const computerPicture = createComputerArtworkSwap(doc, (url) => {
    if (!url) {
      clearPicture();
      return;
    }
    artImg.setAttribute('src', url);
    showPicture(url);
  }, {
    loadImage: deps.loadImage,
    priority: NOW_PLAYING_ART_PRIORITY,
    onArtCount(key, count) {
      if (ctx.destroyed || !artCycle.base || key !== artCycleKey()) return;
      artCycle.count = Math.max(1, count);
      const clamped = artCycle.index >= artCycle.count;
      if (clamped) artCycle.index = 0;
      syncArtNav();
      // The picture we asked for is gone. Load the first one so the counter matches the image.
      if (clamped && artCycle.item) syncPicture(artCycle.item);
    },
  });
  listen(artPrev, 'click', () => stepArt(-1));
  listen(artNext, 'click', () => stepArt(1));

  // Preload both images independently. Only the current station and song
  // may update the visible pair, even if the station logo finishes last.
  function displayRadioPicture(image, { smooth = false } = {}) {
    const prevUrl = artImg.classList.contains('loaded') ? artImg.getAttribute('src') : '';
    const wasStationImage = artImg.classList.contains(STATION_IMAGE_CLASS);
    const prevAspect = artImg.getAttribute('data-aspect') || '';
    art.classList.toggle('is-logo', ctx.current?.type === 'radio' && !picture.showingSong);
    const url = image?.getAttribute('src');
    if (!url) {
      clearArtFx();
      clearArtFade();
      artImg.onload = null;
      artImg.onerror = null;
      artImg.removeAttribute('src');
      artImg.removeAttribute('data-aspect');
      artImg.classList.remove('loaded', STATION_IMAGE_CLASS);
      backdropImg.removeAttribute('src');
      backdrop.hidden = true;
      root.classList.remove('has-picture');
      syncBackdropLayers();
      return;
    }
    if (smooth) crossfadeArtFrom(prevUrl, wasStationImage, prevAspect, url);
    else clearArtFade();
    clearArtFx();
    artImg.classList.toggle(STATION_IMAGE_CLASS, image.classList.contains(STATION_IMAGE_CLASS));
    artImg.setAttribute('src', url);
    showPicture(url, image);
  }

  function songArtPlacement() {
    const display = nowPlayingDisplay(deps.getSettings());
    return display.songArt ? display.songArtPlacement : 'off';
  }

  function applySongPicture({ smooth = false } = {}) {
    const mode = songArtPlacement();
    const songImage = picture.songImage || null;
    if (mode === 'side' && songImage) {
      if (picture.showingSong) {
        picture.showingSong = false;
        displayRadioPicture(picture.logo, { smooth });
      }
      showSideSongArt(songImage.getAttribute('src'));
      return;
    }
    clearSideSongArt();
    if (mode === 'main' && songImage) {
      const changed = !picture.showingSong || artImg.getAttribute('src') !== songImage.getAttribute('src');
      picture.showingSong = true;
      if (changed) displayRadioPicture(songImage, { smooth });
      return;
    }
    if (picture.showingSong) {
      picture.showingSong = false;
      displayRadioPicture(picture.logo, { smooth });
    }
  }

  function clearSongPicture({ smooth = true } = {}) {
    picture.songImage = null;
    clearSideSongArt();
    if (picture.showingSong) {
      picture.showingSong = false;
      displayRadioPicture(picture.logo, { smooth });
    }
  }

  async function loadSongPicture(owner, query, signal) {
    const currentLookup = () => !signal.aborted && !ctx.destroyed && picture === owner;
    function fallbackToStation() {
      if (!currentLookup()) return;
      if (owner.songAbort?.signal === signal) owner.songAbort = null;
      clearSongPicture({ smooth: true });
    }

    try {
      const thumbnail = await deps.fetchSongArtwork(query, { signal });
      if (!currentLookup()) return;
      if (!thumbnail) return fallbackToStation();
      // Keep the station (shared with the player bar) outside this lookup.
      const song = { source: 'song-art', id: JSON.stringify(query), thumbnail };
      const options = { signal, priority: NOW_PLAYING_ART_PRIORITY };
      await deps.resolveArtwork(song, options);
      if (!currentLookup()) return;
      if (!isArtworkRelayUrl(song.thumbnail)) return fallbackToStation();
      const image = make('img');
      await deps.loadImage(image, song.thumbnail, { ...options, requireConnected: false });
      if (!currentLookup()) return;
      owner.songAbort = null;
      owner.songImage = image;
      applySongPicture({ smooth: true });
    } catch {
      fallbackToStation();
    }
  }

  function syncSongPicture(item, shown) {
    const mode = songArtPlacement();
    infoHead.classList.toggle('has-song-art-slot', Boolean(songCoverApplies(item) && mode === 'side'));
    const title = deps.fetchSongArtwork && songCoverApplies(item) && deps.isPlaying()
      && mode !== 'off' ? songView(item, deps.getNowPlaying()).title : '';
    const query = title && announceable(title, shown) ? parseRadioSongQuery(title, shown.title) : null;
    const key = query ? JSON.stringify(query) : '';
    if (key === (picture.songKey || '')) {
      applySongPicture({ smooth: false });
      return;
    }
    picture.songAbort?.abort();
    picture.songAbort = null;
    picture.songKey = key;
    if (!query) return clearSongPicture({ smooth: true });

    // Keep this station's previous cover until its replacement has decoded.
    const owner = picture;
    const controller = new AbortController();
    owner.songAbort = controller;
    void loadSongPicture(owner, query, controller.signal);
  }

  function syncPicture(item, force = false) {
    if (isComputerItem(item)) {
      infoHead.classList.remove('has-song-art-slot');
      if (!picture.local) {
        picture.songAbort?.abort();
        picture.abort?.abort();
        clearPicture();
        picture = { local: true };
      }
      const source = computerItemArtSource(item, { large: true });
      resetArtCycle(source ? computerItemArtKey(item, source) : '', item);
      const index = source ? artCycle.index : 0;
      computerPicture.show(artCycleKey(index), index ? `${source}&index=${index}` : source);
      return;
    }
    resetArtCycle();
    if (picture.local) {
      computerPicture.show('', '');
      picture = { key: '' };
    }
    const shown = item ? shownItem(item, favorite(item), deps.favoriteNames()) : null;
    const stationKey = item ? `${item.id}\u0000${songCoverApplies(item)}` : '';
    const logoKey = pictureKey(item, shown);
    if (!force && logoKey === picture.key) return syncSongPicture(item, shown);

    // A relay URL can arrive between song announcements. Only the logo
    // loader belongs to that URL; the song lookup belongs to the station.
    picture.abort?.abort();
    if (force || !item || !songCoverApplies(item) || picture.stationKey !== stationKey) {
      picture.songAbort?.abort();
      clearPicture();
      picture = { stationKey };
    }
    const mine = picture;
    mine.key = logoKey;
    if (!item) return;
    const controller = new AbortController();
    mine.abort = controller;
    const image = songCoverApplies(item) ? make('img') : artImg;
    loadPicture(item, shown, controller.signal, image).catch(() => '').then(url => {
      if (ctx.destroyed || picture !== mine || controller.signal.aborted) return;
      mine.abort = null;
      // Key the resolved artwork so the next render can reuse it.
      mine.key = pictureKey(item, shown);
      if (image === artImg) {
        if (url) showPicture(url);
        return;
      }
      mine.logo = url ? image : null;
      if (!mine.showingSong) displayRadioPicture(mine.logo);
    });
    syncSongPicture(item, shown);
  }

  let lastBlurPercent;
  function syncBackdropBlur() {
    const blur = normalizeNowPlayingBackgroundBlur(deps.getSettings()?.nowPlayingBackgroundBlur);
    const percent = npOptions.sliderValue('nowPlayingBackgroundBlur') ?? nowPlayingBlurPercent(blur);
    if (root.dataset.backgroundBlur !== String(blur)) root.dataset.backgroundBlur = String(blur);
    if (percent === lastBlurPercent) return;
    lastBlurPercent = percent;
    // Interpolate the original radius and scrim at Sharp, Light, Medium and Strong.
    const scale = (sharp, light, medium, strong) => {
      if (percent <= 25) return sharp + (light - sharp) * percent / 25;
      if (percent <= 50) return light + (medium - light) * (percent - 25) / 25;
      return medium + (strong - medium) * (percent - 50) / 50;
    };
    root.style?.setProperty?.('--np-background-blur', scale(0, 8, 24, 56) + 'px');
    root.style?.setProperty?.('--np-veil-edge', scale(72, 66, 62, 56) + '%');
    root.style?.setProperty?.('--np-veil-mid', scale(34, 28, 22, 16) + '%');
  }

  function syncCoverOpacity(level = nowPlayingDisplay(deps.getSettings?.()).coverLevel) {
    const preview = npOptions.sliderValue('nowPlayingCoverLevel');
    root.style?.setProperty?.('--np-cover-opacity', String(nowPlayingLevelOpacity(preview ?? level)));
  }

  // What is drawn behind the content: the cover (when the mode has one and a
  // picture loaded), the ambient tint in its place (a cover mode, an item,
  // no picture), and the Visualizer layer (its own controller adds
  // has-viz-bg). Either class puts the plate behind the text (the CSS).
  function syncBackdropLayers() {
    const display = nowPlayingDisplay(deps.getSettings?.());
    if (root.dataset.background !== display.background) root.dataset.background = display.background;
    syncCoverOpacity(display.coverLevel);
    const picture = root.classList.contains('has-picture');
    const tinted = display.cover && Boolean(ctx.current) && !picture;
    backdrop.hidden = !(display.cover && picture);
    tint.hidden = !tinted;
    root.classList.toggle('has-tint', tinted);
    root.classList.toggle('has-backdrop', display.cover && (picture || tinted));
    details.hidden = !display.details;
  }

  function syncBackdrop() {
    npOptions.sync();
    syncBackdropBlur();
    syncBackdropLayers();
  }

  function syncArtFrame(v) {
    syncArtLocate();
    setText(artInitials, v.initials);
    artInitials.hidden = !v.initials;
    art.style?.setProperty?.('--ph-hue', String(v.hue));
    root.style?.setProperty?.('--np-tint-hue', String(v.hue));
    art.classList.toggle('is-book-cover', Boolean(v.bookCover));
    art.classList.toggle('is-video-poster', Boolean(v.videoPoster));
    root.classList.toggle('is-mpv-video', Boolean(v.videoPoster) && isMpvPlaybackActive());
  }

  function renderPicture(item, logo) {
    syncPicture(item);
    art.classList.toggle('is-logo', logo && !picture.showingSong);
    syncBackdropLayers();
  }

  let detachBackdrop;
  function mountBackdrop() {
    // The Visualizer behind the tab: its own controller (the Tuner's, made
    // general) adds a dimmed layer under the scrim while it is wanted, follows
    // the strength through the layer's opacity only, and hands the live
    // Visualizer on when the tab is left for the Visualizer or for a Tuner
    // that shows it too. Nothing of the Visualizer loads until it is wanted.
    detachBackdrop = deps.attachBackdrop?.(root, {
      owner: NOW_PLAYING_MODE,
      mode: NOW_PLAYING_MODE,
      layerClass: 'np-viz-bg',
      activeClass: 'has-viz-bg',
      doc,
      // The app as this tab sees it (its own deps, so tests can stand in).
      state: () => ({
        mode: deps.getMode(),
        settings: deps.getSettings() || {},
        isPlaying: deps.isPlaying() === true,
        currentItem: deps.getCurrentItem(),
      }),
      on: deps.subscribe,
      save: deps.saveSettings,
      browserPlaying: () => deps.isBrowserPlaying?.() === true,
      onBrowser: deps.subscribeBrowserState,
      load: deps.visualizerLoad,
      signal: () => deps.signal,
      setTimer: deps.setTimer,
      clearTimer: deps.clearTimer,
      wanted: (appState, context) => nowPlayingVisualizerWanted(appState, { ...context, reducedMotion: reducedMotion() }),
      armed: (appState) => {
        const settings = appState.settings || {};
        return backgroundHasVisualizer(settings.nowPlayingBackground) && settings.visualizerNoticeSeen === true
          && !reducedMotion() && tunerBackgroundAllowsPlayback(appState.currentItem);
      },
      level: (appState) => nowPlayingLevelOpacity(npOptions.sliderValue('nowPlayingVisualizerLevel')
        ?? nowPlayingDisplay(appState.settings).visualizerLevel),
      insert: (parent, layer) => {
        if (typeof parent.insertBefore === 'function') parent.insertBefore(layer, scrim);
        else parent.appendChild(layer);
      },
      handoff: (appState, context) => appState.mode === 'visualizer'
        || (appState.mode === 'tuner' && TUNER_BACKGROUND_RELEASED && tunerBackgroundWanted(appState, context)),
    });
    if (typeof detachBackdrop === 'function') stops.push(() => detachBackdrop());
  }

  function previewSlider(key) {
    if (key === 'nowPlayingCoverLevel') syncCoverOpacity();
    if (key === 'nowPlayingBackgroundBlur') syncBackdropBlur();
    if (key === 'nowPlayingVisualizerLevel') detachBackdrop?.refresh?.();
    if (key === 'nowPlayingArtFxStrength') syncArtFx();
  }

  function onMotion() {
    if (reducedMotion()) clearSideFade();
    void syncArtFx();
    detachBackdrop?.refresh?.();
  }

  function destroy() {
    clearArtFade();
    clearSideSongArt();
    picture.songAbort?.abort();
    picture.abort?.abort();
    computerPicture.show('', '');
    picture = { key: '', abort: null };
  }

  return {
    parts: {
      art, artLocate, artImg, artFade, artInitials, artPrev, artNext, artCounter, songArtBox, songArtImg, songArtFade,
      backdrop, backdropImg, tint, scrim,
    },
    syncArtFrame, renderPicture, syncPicture, syncArtLocate, syncBackdrop, syncBackdropLayers,
    syncArtFx, previewSlider, mountBackdrop, onMotion, destroy,
    onPlayingChange() { if (!artPlaybackActive()) artFx?.resetAudio(); },
    onSilentChange() { if (artPlaybackSilent()) artFx?.resetAudio(); },
    get pictureLoading() { return Boolean(picture.abort); },
  };
}
