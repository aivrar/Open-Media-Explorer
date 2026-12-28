import { syncPlayerDrawer } from './player-drawer.js';
/**
 * The player bar's own surface: its elements, collapse, the title and the
 * line under it, artwork, the favorite star and Media Session metadata.
 * Made once per player.js instance (createPlayerUi), so no state is shared
 * between instances. It never imports player.js; what it needs from there
 * comes in through `ctx`, and `ctx.shared` reads the playback state that
 * player.js owns.
 */

import { getState, emit, isFavorite, subscribe } from './state.js';
import { playlistBadgeName } from './playlists.js';
import { getSourceLabel } from './sources.js';
import {
  artworkSourceFor, computerItemArtKey, computerItemArtSource, createComputerArtworkSwap, STATION_IMAGE_CLASS,
  invalidateExpiredArtwork, isArtworkRelayUrl, isStationImageSource, resolveArtworkRelay,
} from './artwork.js';
import { isComputerItem } from './item-model.js';
import { chapterSubtitle } from '../modes/computer-chapters.js';
import { computerSubtitle } from './computer-play.js';
import {
  markStationImageFailed, peekStationImageUrl, playlistCoverSourceFor, stationImageSourceFor, stationImageUrl,
} from './station-images.js';
import { artworkInitials, initialsHue } from './initials.js';
import { playedStream } from './media-failover.js';
import { favoriteGroupsSnapshot } from './favorite-groups.js';
import { NOW_PLAYING_EVENT, songLine } from './now-playing.js';
import { formatStreamQuality, playedQualityLabel } from './stream-quality.js';
import { favoriteName } from './favorite-names.js';
import { verifiedLabel } from './stream-verify.js';
import { partLabel } from './media-parts.js';
import { seekKeyTarget } from './seek-keys.js';

export function $(id) { return document.getElementById(id); }

export function seekArrowKey(event, position) {
  const range = event.currentTarget;
  if (range.disabled) return;
  const current = Number.isFinite(position) ? position : Number(range.value);
  const next = seekKeyTarget(event, current, Number(range.max), Number(range.min));
  if (next == null) return;
  range.value = String(next);
  range.dispatchEvent(new Event('input', { bubbles: true }));
  range.dispatchEvent(new Event('change', { bubbles: true }));
}

export function fmtTime(s) {
  if (!Number.isFinite(s)) return '--:--';
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const REMAINING_TIME_KEY = 'worldmedia.playerbar.remainingTime';
let remainingTime = false;
try { remainingTime = globalThis.localStorage?.getItem(REMAINING_TIME_KEY) === '1'; } catch {}

export function bindDurationToggle(button, refresh) {
  if (!button) return () => {};
  button.setAttribute('aria-label', 'Show remaining time');
  const toggle = () => {
    if (button.disabled) return;
    remainingTime = !remainingTime;
    try {
      if (remainingTime) globalThis.localStorage?.setItem(REMAINING_TIME_KEY, '1');
      else globalThis.localStorage?.removeItem(REMAINING_TIME_KEY);
    } catch { /* Keep the session preference when storage is unavailable. */ }
    emit('player-duration-change');
  };
  button.addEventListener('click', toggle);
  const unsubscribe = subscribe('player-duration-change', refresh);
  return () => {
    button.removeEventListener('click', toggle);
    unsubscribe();
  };
}

export function updateDuration(button, duration, position = 0) {
  if (!button) return;
  const finite = Number.isFinite(duration) && duration > 0;
  const remaining = finite && remainingTime;
  const elapsed = Number.isFinite(position) ? Math.max(0, position) : 0;
  const text = !finite ? '--:--' : remaining
    ? '-' + fmtTime(Math.max(0, duration - elapsed))
    : fmtTime(duration);
  if (button.textContent !== text) {
    button.textContent = text;
    button.setAttribute('aria-description', text);
  }
  if (button.disabled !== !finite) button.disabled = !finite;
  const label = remaining ? 'Show total duration' : 'Show remaining time';
  if (button.title !== label) {
    button.title = label;
    button.setAttribute('aria-pressed', String(remaining));
  }
}

/** Player-bar clock, seek bar, and play icon while embedded MPV owns the video. */
export function applyMpvTransport(elements, bar, snapshot, { opening = false, scrubbing = false, scrubPosition = null } = {}) {
  const snap = snapshot || {};
  const playing = snap.playing === true && snap.paused !== true && snap.eof !== true;
  const showPause = opening || ((snap.playing === true || snap.buffering === true) && snap.paused !== true && snap.eof !== true);
  elements.iconPlay?.toggleAttribute('hidden', showPause);
  elements.iconPause?.toggleAttribute('hidden', !showPause);
  const action = showPause ? 'Pause' : 'Play';
  if (elements.play) {
    elements.play.hidden = false;
    elements.play.disabled = false;
    elements.play.title = action;
    elements.play.setAttribute('aria-label', action);
    elements.play.setAttribute('aria-pressed', playing ? 'true' : 'false');
    if (snap.buffering === true) elements.play.setAttribute('aria-busy', 'true');
    else elements.play.removeAttribute?.('aria-busy');
  }
  bar?.classList.toggle('is-connecting', snap.buffering === true);
  const duration = snap.duration;
  const hasDuration = Number.isFinite(duration) && duration > 0;
  const seekable = hasDuration && snap.seekable !== false;
  const position = scrubbing ? scrubPosition : snap.position;
  const shown = Number.isFinite(position) ? Math.max(0, hasDuration ? Math.min(position, duration) : position) : NaN;
  const text = fmtTime(shown);
  if (elements.time && elements.time.textContent !== text) elements.time.textContent = text;
  updateDuration(elements.dur, duration, shown);
  if (elements.seek) {
    elements.seek.classList.remove('is-no-length', 'is-live');
    elements.dur?.classList.remove('is-no-length');
    elements.seek.disabled = !seekable;
    elements.seek.min = '0';
    elements.seek.step = 'any';
    if (hasDuration) elements.seek.max = String(duration);
    const value = hasDuration && Number.isFinite(shown) ? String(shown) : '0';
    if ((!scrubbing || !hasDuration) && elements.seek.value !== value) elements.seek.value = value;
  }
  return { playing, hasDuration, seekable, duration, shown };
}

const PLAYER_BAR_COLLAPSED_KEY = 'worldmedia.playerbar.collapsed';

// The track menu owns its choices. Observe replacements (including late native
// TextTracks) only while an online video needs a permanent button slot.
export function streamSubtitleSlot(button, menu, Observer = globalThis.MutationObserver) {
  let observer;
  let reserved = false;
  const title = button?.title;
  const sync = () => {
    if (!reserved) return;
    const unavailable = !menu.children.length;
    if (button.hidden) button.hidden = false;
    button.disabled = unavailable;
    button.setAttribute('aria-disabled', String(unavailable));
    button.title = unavailable ? 'No subtitles available' : title;
  };
  return (reserve) => {
    if (!button || !menu) return;
    if (reserve && !reserved && Observer) {
      observer = new Observer(sync);
      observer.observe(menu, { childList: true });
      // Reset can hide the control twice without changing an already empty menu.
      observer.observe(button, { attributes: true, attributeFilter: ['hidden'] });
    } else if (!reserve && reserved) {
      observer?.disconnect();
      button.hidden = !menu.children.length;
      button.disabled = false;
      button.removeAttribute('aria-disabled');
      button.title = title;
    }
    reserved = reserve;
    sync();
  };
}

export function createPlayerUi(ctx) {
  const {
    shared, clearPendingComputerStart, getComputerLevellingDetails, currentSongTitle,
    releaseBrowserBar, setMuted, isBrowserLeadingBar, activeBarFavoriteItem, syncIdleOrBrowserBar,
  } = ctx;
  let bar = null;
  let stopPlaylistNames = null;
  let elements = null;

  let computerTrackMessage = '';
  let computerTrackMessageAlert = false;
  let computerTrackMessageTimer;
  let metadataArtworkToken = 0;
  let metaLineShowsItem = false; // the meta line shows the item's own line, not a status
  let songMetadataSaved = false; // Media Session metadata was replaced by a song
  let metadataBeforeSong = null;
  let computerMediaMetadata = null;

  function syncComputerMediaSession(item, artwork = elements?.art.getAttribute('src') || '') {
    const mediaSession = globalThis.navigator?.mediaSession;
    if (!mediaSession || typeof globalThis.MediaMetadata !== 'function') return;
    try {
      if (isComputerItem(item)) {
        const { artist, album, episodeTitle } = item._extra?.computer || {};
        computerMediaMetadata ??= { previous: mediaSession.metadata ?? null };
        mediaSession.metadata = new globalThis.MediaMetadata({
          title: shownTitle(item), artist: episodeTitle ?? artist ?? '', album: album || '',
          artwork: artwork ? [{ src: artwork }] : [],
        });
      } else if (computerMediaMetadata) {
        mediaSession.metadata = computerMediaMetadata.previous;
        computerMediaMetadata = null;
      }
    } catch (_) {}
  }

  /** The name the player bar shows for an item: the user's own name for a
   *  saved favorite (favorite-names.js), else its title. */
  function shownTitle(item) {
    if (!item) return '';
    return (isFavorite(item.id) && favoriteName(item.id)) || item.title || '';
  }

  /** Song title as Media Session metadata (title = song, artist = station);
   *  whatever was there before comes back when the song goes away. */
  function syncSongMediaSession(title) {
    const mediaSession = globalThis.navigator?.mediaSession;
    if (!mediaSession) return;
    const { currentItem } = shared;
    if (title && currentItem && typeof globalThis.MediaMetadata === 'function') {
      try {
        if (!songMetadataSaved) {
          metadataBeforeSong = mediaSession.metadata ?? null;
          songMetadataSaved = true;
        }
        mediaSession.metadata = new globalThis.MediaMetadata({ title, artist: shownTitle(currentItem) });
      } catch (_) {}
      return;
    }
    if (!songMetadataSaved) return;
    songMetadataSaved = false;
    try { mediaSession.metadata = metadataBeforeSong; } catch (_) {}
    metadataBeforeSong = null;
  }

  function onSongChange(state) {
    const title = state?.title || null;
    // Never pair one station's song with another station's name.
    syncSongMediaSession(title && state?.itemId === shared.currentItem?.id ? title : null);
    // A status (reconnecting, an error, resolving) keeps the line; the song
    // comes back with the item's line once the status is gone.
    if (shared.currentItem && elements && metaLineShowsItem) setMetaText(shared.currentItem);
    emit(NOW_PLAYING_EVENT, {
      itemId: state?.itemId || '',
      mediaId: state?.mediaId || '',
      title,
      changedAt: Number.isFinite(state?.changedAt) ? state.changedAt : Date.now(),
    });
  }

  function refreshPlaylistName() {
    if (metaLineShowsItem && shared.currentItem?.source === 'playlist' && !isBrowserLeadingBar()) {
      setMetaText(shared.currentItem);
    }
  }

  function bindElements() {
    stopPlaylistNames ??= subscribe('playlists-change', refreshPlaylistName);
    bar = $('player-bar');
    const seek = $('player-seek');
    let dur = $('player-dur');
    if (dur?.tagName === 'SPAN') {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = dur.id;
      button.className = 'player-time duration-toggle';
      button.textContent = dur.textContent;
      dur.replaceWith(button);
      dur = button;
    }
    let waveformHoverCard = seek?.parentElement?.querySelector?.('.waveform-hover-card') || null;
    if (!waveformHoverCard && seek?.parentElement && typeof document?.createElement === 'function') {
      waveformHoverCard = document.createElement('div');
      waveformHoverCard.className = 'waveform-hover-card';
      waveformHoverCard.hidden = true;
      waveformHoverCard.setAttribute('aria-hidden', 'true');
      seek.parentElement.appendChild(waveformHoverCard);
    }
    elements = {
      audio:    $('audio-el'),
      standby:  $('computer-audio-el'),
      video:    $('video-el'),
      videoFlipCues: $('video-flip-cues'),
      title:    $('player-title'),
      source:   $('player-source'),
      art:      $('player-art'),
      artInitials: $('player-art-initials'),
      skipBack: $('player-skip-back'),
      play:     $('player-play'),
      iconPlay: $('icon-play'),
      iconPause:$('icon-pause'),
      stop:     $('player-stop'),
      skipForward: $('player-skip-forward'),
      previousPartSlot: $('player-previous-part-slot'),
      nextPartSlot: $('player-next-part-slot'),
      shuffle: $('player-shuffle'),
      previousPart: $('player-previous-part'),
      nextPart: $('player-next-part'),
      resumeActions: $('player-resume-actions'),
      resumePart: $('player-resume-part'),
      startOver: $('player-start-over'),
      seek,
      waveform: $('player-waveform'),
      waveformHoverCard,
      flip:     $('player-flip'),
      fullscreenFlip: $('video-flip-btn'),
      time:     $('player-time'),
      dur,
      vol:      $('player-volume'),
      volControl: $('player-volume-control'),
      volDown:  $('player-volume-down'),
      volUp:    $('player-volume-up'),
      volReadout: $('player-volume-readout'),
      mute:     $('player-mute'),
      loudness: $('player-loudness-btn'),
      nextBroken: $('player-next-broken'),
      capture: $('player-capture'),
      fav:      $('player-fav'),
      favCat:   $('player-fav-cat'),
      barHide:  $('player-bar-hide'),
      barShow:  $('player-bar-show'),
      barRestore: $('player-bar-restore'),
    };
    return { bar, elements };
  }

  let barCollapsed = false;

  function readBarCollapsed() {
    try { return globalThis.localStorage?.getItem?.(PLAYER_BAR_COLLAPSED_KEY) === '1'; } catch (_) { return false; }
  }

  function saveBarCollapsed(collapsed) {
    try {
      if (collapsed) globalThis.localStorage?.setItem?.(PLAYER_BAR_COLLAPSED_KEY, '1');
      else globalThis.localStorage?.removeItem?.(PLAYER_BAR_COLLAPSED_KEY);
    } catch (_) {}
  }

  function applyBarVisibility() {
    if (!bar) return;
    bar.classList.toggle('is-collapsed', barCollapsed);
    bar.hidden = barCollapsed;
    const app = document.getElementById('app');
    syncPlayerDrawer(app, bar);
    app?.classList.toggle('player-collapsed', barCollapsed);
    if (elements?.barRestore) elements.barRestore.hidden = !barCollapsed;
  }

  function setPlayerBarHidden(hidden) {
    barCollapsed = Boolean(hidden);
    saveBarCollapsed(barCollapsed);
    applyBarVisibility();
    if (!barCollapsed) syncPlayerStationImage();
  }

  /** The line under the title. A status or error message is also put in the
   *  tooltip, so a text cut off by the narrow column can be read in full; the
   *  normal source line clears it again (or sets `hover`, for a song). Text
   *  only, never markup. Only setMetaText() writes the item's own line. */
  function setSourceLine(text, { status = false, hover = '', itemLine = false, song = false, alert = false } = {}) {
    elements.source.textContent = text;
    elements.source.title = status ? text : hover;
    metaLineShowsItem = itemLine && !status;
    elements.source.classList?.toggle?.('is-alert', alert === true);
    // The song stands out (larger, brighter; base.css .player-source.is-song).
    elements.source.classList?.toggle?.('is-song', song === true && !status);
    // The item's own source line. Only it takes the "Loading..." prefix while
    // a stream connects (base.css #player-bar.is-connecting): a status line
    // (Resolving, Trying stream, Reconnecting) already says what is going on.
    elements.source.classList?.toggle?.('is-item-line', itemLine === true && !status && song !== true);
  }

  function setComputerTrackMessage(message, alert = false) {
    computerTrackMessageAlert = Boolean(message && alert);
    if (computerTrackMessage === message) return;
    computerTrackMessage = message;
    emit('computer-track-message', message);
  }

  function clearComputerTrackMessage() {
    clearTimeout(computerTrackMessageTimer);
    setComputerTrackMessage('');
  }

  function getComputerPlayMessage() { return computerTrackMessage; }

  function showComputerPlayMessage(message, { transient = false, duration = 4_000, alert = false } = {}) {
    if (!shared.currentItem || !elements || bar.hidden) return false;
    clearTimeout(computerTrackMessageTimer);
    setSourceLine(message, { status: true, alert });
    setComputerTrackMessage(transient ? message : '', alert);
    if (transient) {
      computerTrackMessageTimer = setTimeout(() => {
        setComputerTrackMessage('');
        if (elements.source.textContent !== message) return;
        if (shared.playbackProblem) {
          setSourceLine(shared.reconnectStatus || shared.playbackProblem.message || 'This stream could not be played', {
            status: true, alert: !shared.reconnectStatus && shared.playbackProblem.alert === true,
          });
        } else setMetaText(shared.currentItem);
      }, duration);
    }
    return true;
  }

  function showComputerSelectionMessage(message) {
    clearPendingComputerStart();
    return showComputerPlayMessage(message, { transient: true, duration: 5_000, alert: true });
  }

  /** The player bar's name line; a long name ends in an ellipsis, so the whole
   *  of it is on hover. */
  function setTitleLine(text) {
    elements.title.textContent = text;
    const locate = elements.title.classList?.contains?.('is-locatable')
      && elements.title.getAttribute('aria-description');
    elements.title.title = locate ? `${text} (${locate})` : text;
  }

  function setMetaText(item) {
    setTitleLine(shownTitle(item) || 'Untitled');
    if (shared.pendingPartResume) {
      const title = elements.title.textContent;
      setSourceLine(title, { hover: title, itemLine: true });
      return;
    }
    const progress = shared.playSession.failover;
    if (progress?.itemId === item.id && progress.state === 'trying' && progress.total > 1) {
      const { index, total, sourceNote } = progress;
      const source = sourceNote ? ' (' + sourceNote + ')' : '';
      const trying = index === 1 ? 'Trying stream 1 of ' + total
        : 'Stream ' + (index - 1) + ' failed - trying backup ' + index + ' of ' + total;
      setSourceLine(trying + source + '...', { status: true });
      return;
    }
    const message = shared.reconnectStatus || computerTrackMessage
      || shared.playbackProblem?.message || shared.pendingComputerStart?.hint;
    if (message) {
      const isAlert = !shared.reconnectStatus && (computerTrackMessage ? computerTrackMessageAlert : shared.playbackProblem?.alert === true);
      setSourceLine(message, { status: true, alert: isAlert });
      return;
    }
    if (isComputerItem(item)) {
      if (shared.playSession.videoAutoplayBlocked) {
        setSourceLine('Press Play to start.', { status: true });
        return;
      }
      if (shared.playSession.videoStartTimer != null || shared.computerPlayback?.preparing || shared.computerPlayback?.audioPreparing) {
        setSourceLine('Preparing...', { status: true });
        return;
      }
      const { chapters, format, formatDetails } = item._extra?.computer || {};
      const originalFormat = shared.computerPlayback?.converted ? formatDetails || format : format;
      const chapter = chapterSubtitle(chapters, shared.chapterIndex);
      const line = [computerSubtitle(item), chapter].filter(Boolean).join(' \u00b7 ');
      const levelling = getComputerLevellingDetails(item.id);
      const hover = [chapter && line, getState().settings.showTechnicalDetails && originalFormat, levelling?.title].filter(Boolean);
      if (!chapter && hover.length && line) hover.unshift(line);
      setSourceLine([line, levelling?.text].filter(Boolean).join(' \u00b7 '), { itemLine: true, hover: hover.join('\n') });
      return;
    }
    const source = item.source === 'playlist' ? playlistBadgeName(item) : getSourceLabel(item.source);
    const line = [source, item.country, item.language].filter(Boolean).join(' \u00B7 ');
    const song = currentSongTitle(item);
    // Stream format and bitrate go on hover only, after the normal line: the
    // visible column is too narrow for them.
    // The format and bitrate of the stream that plays, when they are known.
    const { playSession } = shared;
    const candidate = playSession.candidate;
    const listed = playSession.orderedAddresses
      ? formatStreamQuality({ ...candidate, hls: candidate?.kind === 'hls' })
      : playedQualityLabel(item, playedStream(item));
    // Auto (verified): said plainly when a verified better stream plays.
    const quality = [listed, shared.verifiedPlaying && shared.currentItem === item ? verifiedLabel(shared.verifiedPlaying) : '']
      .filter(Boolean).join('\n');
    if (!song) {
      const part = partLabel(item, shared.partPlayback);
      setSourceLine(part || line, {
        itemLine: true, hover: part || quality ? [part, line, quality].filter(Boolean).join('\n') : '',
      });
      return;
    }
    // The song replaces the line; its full text and the normal line stay readable on hover.
    const text = songLine(song);
    setSourceLine(text, { hover: [text, line, quality].filter(Boolean).join('\n'), itemLine: true, song: true });
  }

  /** Initials on a coloured square behind the artwork, the same as on the
   *  cards, so an item without artwork is not an empty box. */
  function setArtInitials(item) {
    const node = elements.artInitials;
    if (!node) return;
    node.classList?.remove?.('is-emblem');
    const name = shownTitle(item);
    const initials = artworkInitials(name);
    node.textContent = initials;
    node.hidden = !initials;
    node.style?.setProperty?.('--ph-hue', String(initialsHue(name)));
  }

  function setMeta(item) {
    releaseBrowserBar();
    // While the Browser led the bar its title was a "click to open Browser"
    // button. Plain text again, unless player-locate.js owns it by now.
    if (elements.title && !elements.title.classList?.contains?.('is-locatable')) {
      elements.title.removeAttribute?.('role');
      elements.title.removeAttribute?.('tabindex');
    }
    if (elements.art) {
      elements.art.onload = null;
      elements.art.onerror = null;
    }
    bar.classList.remove('is-idle', 'is-browser-playing');
    if (elements.fav) elements.fav.hidden = false;
    if (elements.play) elements.play.disabled = false;
    if (elements.stop) elements.stop.disabled = false;
    if (elements.audio && elements.mute) setMuted(elements.audio.muted);
    applyBarVisibility();
    setMetaText(item);
    setArtInitials(item);
    setPlayerArtwork(item);
    syncComputerMediaSession(item);
    syncFavButton();
  }

  // The station picture and playlist cover the player bar was last drawn with ('' for none).
  let playerStationImage = '';
  let playerPlaylistCover = '';

  let computerArtwork;

  /** The station pictures changed (startup list, Refresh, or one would not
   *  load): redraw the player bar's picture, which the Tuner shows too, only
   *  when the playing item's picture is a different one now. Playback and the
   *  rest of the bar are left alone. Returns true when it was redrawn. */
  function syncPlayerStationImage() {
    if (!bar || bar.hidden) return false;
    if (!shared.currentItem) {
      if (!isBrowserLeadingBar()) return false;
      const liveItem = activeBarFavoriteItem();
      const nextCustom = liveItem ? stationImageSourceFor(liveItem) : '';
      if (nextCustom === playerStationImage) return false;
      syncIdleOrBrowserBar();
      return true;
    }
    if (isComputerItem(shared.currentItem)) return false;
    if (stationImageSourceFor(shared.currentItem) === playerStationImage
        && playlistCoverSourceFor(shared.currentItem) === playerPlaylistCover) return false;
    setPlayerArtwork(shared.currentItem);
    return true;
  }

  /** The player bar's picture (also what the Tuner shows): the user's own
   *  station picture first, then the item's relay artwork, then the playlist
   *  default cover. A station picture that will not load falls back in order. */
  function setPlayerArtwork(item) {
    elements.art.dataset.stationId = item.id;
    const artworkToken = ++metadataArtworkToken;
    playerStationImage = isComputerItem(item) ? '' : stationImageSourceFor(item);
    playerPlaylistCover = isComputerItem(item) ? '' : playlistCoverSourceFor(item);
    const current = () => artworkToken === metadataArtworkToken && shared.currentItem === item;
    const latest = () => artworkToken === metadataArtworkToken;
    // The class follows what the bar shows: on only while a station picture is
    // on screen (shown whole on the bar, base.css), off while the box is empty,
    // loading, or showing remote artwork (which has its own fit).
    const setFit = (custom) => elements.art.classList?.toggle?.(STATION_IMAGE_CLASS, custom);
    // A radio or TV station's own artwork is its logo, often a wide wordmark:
    // shown whole in the square (base.css), as on the Library and Tuner cards.
    elements.art.classList?.toggle?.('is-logo', item?.type === 'radio' || item?.type === 'tv');
    const clearArt = () => {
      setFit(false);
      elements.art.removeAttribute('src');
      elements.art.style.opacity = '0';
    };
    const showSource = (src, onFail = null, custom = false) => {
      elements.art.referrerPolicy = 'no-referrer';
      // A newer picture replaces these handlers; a stale event changes nothing.
      elements.art.onload = () => {
        if (!latest()) return;
        setFit(custom);
        elements.art.style.opacity = '1';
      };
      elements.art.onerror = () => {
        if (!latest()) return;
        clearArt();
        if (current()) onFail?.();
      };
      if (elements.art.getAttribute('src') !== src) {
        setFit(false);
        elements.art.style.opacity = '0';
        elements.art.src = src;
      } else if (elements.art.complete && elements.art.naturalWidth > 0) {
        elements.art.onload();
      }
    };
    const showStationPicture = (source, onFail) => {
      const failed = () => {
        markStationImageFailed(source);
        if (current()) onFail?.();
      };
      const ready = peekStationImageUrl(source);
      if (ready) {
        showSource(ready, failed, true);
        return;
      }
      // Initials while the picture is fetched; a fetch that stalls or fails
      // leaves the box empty and unmarked.
      clearArt();
      stationImageUrl(source).then((url) => { if (current()) showSource(url, failed, true); }, failed);
    };
    const showPlaylistCover = () => {
      const cover = playlistCoverSourceFor(item);
      if (!cover || !current()) {
        clearArt();
        return;
      }
      showStationPicture(cover, () => clearArt());
    };
    const attachArtwork = (retried = false) => {
      if (!current()) return;
      if (!isArtworkRelayUrl(item.thumbnail)) {
        showPlaylistCover();
        return;
      }
      showSource(item.thumbnail.trim(), retried ? showPlaylistCover : () => {
        if (!current()) return;
        if (!invalidateExpiredArtwork(item)) {
          showPlaylistCover();
          return;
        }
        resolveArtworkRelay(item, { priority: 20 })
          .then(() => attachArtwork(true))
          .catch(() => { if (current()) showPlaylistCover(); });
      });
    };
    const showOwnArtwork = () => {
      if (isArtworkRelayUrl(item.thumbnail)) {
        attachArtwork(false);
      } else {
        const immediateCover = artworkSourceFor(item);
        if (isStationImageSource(immediateCover)) {
          showPlaylistCover();
          return;
        }
        clearArt();
        resolveArtworkRelay(item, { priority: 20 })
          .then(() => attachArtwork(false))
          .catch(() => { if (current()) showPlaylistCover(); });
      }
    };
    if (isComputerItem(item)) {
      if (!computerArtwork) {
        clearArt();
        elements.art.onload = elements.art.onerror = null;
        computerArtwork = createComputerArtworkSwap(document, (url) => {
          if (url) elements.art.setAttribute('src', url);
          else elements.art.removeAttribute('src');
          elements.art.style.opacity = url ? '1' : '0';
          syncComputerMediaSession(shared.currentItem, url);
        }, { priority: 20 });
      }
      const source = computerItemArtSource(item);
      computerArtwork.show(computerItemArtKey(item, source), source);
      return;
    }
    computerArtwork?.show('', '');
    computerArtwork = null;
    const custom = playerStationImage;
    if (!custom) {
      showOwnArtwork();
      return;
    }
    // Marking it failed redraws every view, this one included (initPlayer).
    showStationPicture(custom, showOwnArtwork);
  }

  /** Reflect the favorited state of the currently-playing item on the player
   *  bar's star. Called from setMeta() and from the favorites-change subscription
   *  so the star stays in sync even if the user toggles via a Library card. */
  function syncFavButton() {
    if (!elements?.fav) return;
    const item = activeBarFavoriteItem();
    if (!item) {
      elements.fav.hidden = true;
      if (elements.favCat) elements.favCat.hidden = true;
      return;
    }
    elements.fav.hidden = false;
    const fav = isFavorite(item.id);
    elements.fav.classList.toggle('is-fav', fav);
    elements.fav.setAttribute('aria-pressed', fav ? 'true' : 'false');
    elements.fav.title = fav ? 'Remove from favorites' : 'Add to favorites';
    elements.fav.setAttribute('aria-label', elements.fav.title);
    if (elements.favCat) {
      elements.favCat.hidden = false;
      const names = fav ? favoriteGroupsSnapshot().namesOf(item.id) : [];
      const summary = names.join(', ');
      elements.favCat.classList.toggle('is-set', names.length > 0);
      const tip = names.length > 0
        ? `Categories: ${summary}`
        : (fav ? 'Choose Favorites category' : 'Add to Favorites category');
      elements.favCat.title = tip;
      elements.favCat.setAttribute('aria-label', tip);
    }
  }

  /** Whether the line under the title shows the item's own line (not a status). */
  function showsItemLine() {
    return metaLineShowsItem;
  }

  /** A favorite renamed while its song shows: the Media Session entry follows. */
  function refreshSongMetadata() {
    if (songMetadataSaved) syncSongMediaSession(currentSongTitle(shared.currentItem) || null);
  }

  function restoreBarVisibility() {
    barCollapsed = readBarCollapsed();
    applyBarVisibility();
  }

  function resetComputerArtwork() {
    computerArtwork?.show('', '');
    computerArtwork = null;
  }

  /** A late artwork load for the item before no longer counts. */
  function invalidateArtwork() {
    metadataArtworkToken += 1;
  }

  /** The Browser bar drew this station picture ('' for none). */
  function setStationImageShown(source) {
    playerStationImage = source;
  }

  return {
    destroy() {
      stopPlaylistNames?.();
      stopPlaylistNames = null;
    },
    applyBarVisibility, bindElements, clearComputerTrackMessage, getComputerPlayMessage,
    invalidateArtwork, onSongChange, refreshSongMetadata, resetComputerArtwork,
    restoreBarVisibility, setArtInitials, setMeta, setMetaText, setPlayerArtwork,
    setPlayerBarHidden, setSourceLine, setStationImageShown, setTitleLine, showComputerPlayMessage,
    showComputerSelectionMessage, shownTitle, showsItemLine, syncComputerMediaSession,
    syncFavButton, syncPlayerStationImage,
  };
}
