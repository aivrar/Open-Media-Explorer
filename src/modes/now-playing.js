/**
 * Now Playing tab: whatever plays now, shown large. The station or item
 * picture (with the same initials tile as the cards), its name and category,
 * the song the station announces with the star and Copy, the stream details
 * the app already knows, and a large copy of the player bar's LED sound meter,
 * over a blurred and dimmed copy of the picture.
 *
 * It only reads what other parts of the app keep: the player (the item, the
 * song, the stream it plays), the favorites, the station pictures, the play
 * clock and the shared sound signal. While idle it can replay recent media
 * and lazily display its thumbnails. It never touches Web Audio.
 *
 * Costs nothing while closed: leaving the tab removes every listener, timer,
 * picture load and the meter's subscription (mountNowPlaying's destroy). While
 * open, it changes only on events; one timer moves the "Playing for" line on
 * once a minute while something plays and the window is shown.
 */

import {
  addFavorite as appAddFavorite, getState, isFavorite as appIsFavorite, normalizeNowPlayingBackgroundBlur, nowPlayingBlurPercent,
  removeFavorite as appRemoveFavorite, saveSettings, subscribe as appSubscribe,
} from '../lib/state.js';
import {
  BROWSER_BAR_CHANGE, COMPUTER_CONVERTED_CHANGE, COMPUTER_LEVELLING_CHANGE, PLAYER_SILENT_CHANGE,
  getAudioSignal, getComputerLevellingDetails, getCurrentItem as appCurrentItem,
  getNowPlaying as appNowPlaying, getCurrentPart, getPlaybackActionCount, isBrowserLeadingBar as appIsBrowserLeadingBar,
  getCurrentPlaybackPosition, isComputerPlaybackConverted, isMediaAdvancing, isPlayerSilent, seekToPosition,
  beginSeekScrub, endSeekScrub, playItem,
} from '../lib/player.js';
import { clearRecentPlays, getRecentPlays, onRecentPlaysChange, RECENT_PLAYS_CLEAR_FAILED, recentPlayKey } from '../lib/recent-plays.js';
import { isContentAllowed, showExplicitContent } from '../lib/content-rating.js';
import { cueTimingFields } from '../lib/cue-sheet.js';
import { COMPUTER_LOCK_EVENT } from '../lib/computer-lock.js';
import {
  endMpvScrub, getMpvScrubPosition, getMpvSnapshot, isMpvPlaybackActive, isMpvScrubbing, MPV_SCRUB_CHANGE,
  noteMpvScrub, subscribeMpvPlayback,
} from '../lib/mpv-playback.js';
import { addBookBookmark, listBookBookmarks, onBookBookmarksChange, removeBookBookmark } from '../lib/book-bookmarks.js';
import { onBookNotesChange, readBookNote } from '../lib/book-notes.js';
import { listComputerBookExtras } from '../lib/computer-client.js';
import { durationText, durationTooltip, entryDurationText } from '../lib/computer-catalog.js';
import { getComputerLibrary as appGetComputerLibrary, subscribeComputerLibrary as appSubscribeComputerLibrary } from '../lib/computer-library.js';
import {
  describeComputerConversion, describeComputerShuffleScope, isComputerShuffle,
  onComputerShuffleChange, readBookResumeByKey, playComputerEntries,
  reportMissingComputerFile, reportOfflineComputerFolder,
} from '../lib/computer-play.js';
import { closeBookNotes, openBookNotes } from './book-notes.js';
import { openBookReader } from './book-reader.js';
import { chapterIndexAt, chapterSubtitle, normalizeChapters } from './computer-chapters.js';
import { stationLocation, PLAYER_LOCATE_LABEL } from '../lib/player-locate.js';
import { isComputerItem } from '../lib/item-model.js';
import { partLabel } from '../lib/media-parts.js';
import { NOW_PLAYING_EVENT } from '../lib/now-playing.js';
import { bindSongStar as appBindSongStar } from '../lib/song-star.js';
import { stationSongBlock, starredSongs } from '../lib/starred-songs.js';
import { favoriteNamesSnapshot, withFavoriteName } from '../lib/favorite-names.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupsSnapshot } from '../lib/favorite-groups.js';
import { closeCategoryMenu, toggleCategoryMenu } from './library/card-category.js';
import { loadPlaylistBadgeNames, playlistBadgeName } from '../lib/playlists.js';
import { getSourceLabel } from '../lib/sources.js';
import { cleanBitrate, cleanCodec, formatStreamQuality } from '../lib/stream-quality.js';
import { onPlayedStreamChange, playedStreamOf, stationStreamLabel } from '../lib/played-streams.js';
import {
  computerArtSource, computerArtToken, computerItemArtKey, computerItemArtSource, createComputerArtworkSwap, invalidateExpiredArtwork, isArtworkRelayUrl, loadArtworkImage,
  playlistCoverSourceFor, resolveArtworkRelay, stationImageSourceFor, STATION_IMAGE_CLASS,
} from '../lib/artwork.js';
import { loadStationImages, onStationImagesChange as appOnStationImagesChange, stationImagesSnapshot } from '../lib/station-images.js';
import { artworkInitials, initialsHue } from '../lib/initials.js';
import {
  DEFAULT_METER_APPEARANCE, METER_BAND_OPTIONS, METER_PALETTE_OPTIONS, METER_STYLE_OPTIONS, createPlayerMeter,
  meterAppearanceFromSettings, meterPaletteSwatch, meterStyleId,
} from '../lib/player-meter.js';
import { createPlayerWaveform, interactiveSeekLimit } from '../lib/player-waveform.js';
import { bindDurationToggle, fmtTime, seekArrowKey, updateDuration } from '../lib/player-ui.js';
import { MEDIA_ADVANCING_EVENT, playClock as appPlayClock } from '../lib/play-clock.js';
import { COPIED_SONG_LABEL, COPIED_MS, COPY_FAILED, COPY_SONG_LABEL } from '../lib/copy-labels.js';
import { bestStreamAutoOn } from '../lib/best-stream.js';
import { isTabShown } from '../lib/top-tabs.js';
import { fetchRadioSongArtwork, parseRadioSongQuery } from '../lib/song-artwork.js';
import { checkWikipediaTarget, fetchWikipediaSummary, wikipediaQueryFor } from '../lib/wikipedia.js';
import {
  getWikipediaOverride, onWikipediaOverridesChange, removeWikipediaOverride, setWikipediaOverride,
} from '../lib/wikipedia-overrides.js';
import {
  fetchBrowserState as appFetchBrowserState,
  getBrowserState as appGetBrowserState,
  isBrowserPlayingAudio,
  isWebBookmarkItem,
  makeLiveBrowserItem,
  subscribeBrowserState as appSubscribeBrowserState,
  webItemUrl,
} from '../lib/browser-client.js';
import { createBestStreamStatus } from './library/other-streams.js';
import { enabledSurpriseSources, mountSurprise } from './now-playing-surprise.js';
import { createNowPlayingOptions } from './now-playing-options.js';
import { attachVisualizerBackdrop } from './visualizer-backdrop.js';
import {
  backgroundHasVisualizer, nowPlayingDisplay, nowPlayingLevelOpacity, nowPlayingVisualizerWanted, prefersReducedMotion,
} from '../lib/now-playing-background.js';
import { TUNER_BACKGROUND_RELEASED, tunerBackgroundAllowsPlayback, tunerBackgroundWanted } from '../lib/tuner-background.js';
import { loudnessStatus } from '../lib/loudness-schedule.js';

// The meter customizer's styles (src/styles/meter-stylizer.css) load with this
// module. A dynamic import, so the bundler makes a stylesheet of it while a
// plain Node test, which cannot load a .css file, just skips it.
import('../styles/meter-stylizer.css').catch(() => {});
// The options popover's styles, the same way (now-playing.css itself has no
// transitions; the popover's own sheet is kept apart).
import('../styles/now-playing-options.css').catch(() => {});

export const NOW_PLAYING_MODE = 'now-playing';

/** About this many LED segments over the large meter's height. */
export const NOW_PLAYING_METER_SEGMENTS = 20;
/** Artwork priority: the same as the player bar's picture. */
export const NOW_PLAYING_ART_PRIORITY = 20;

export const NOW_PLAYING_TEXT = Object.freeze({
  emptyTitle: 'Nothing is playing',
  emptyText: 'Play a station, a channel, a podcast or a video, and it is shown here with its picture, '
    + 'the song and the stream details.',
  emptyHint: 'Find something in the Library, or turn the dial in the Tuner.',
  openLibrary: 'Open the Library',
  openTuner: 'Open the Tuner',
  songHeading: 'Song',
  noSong: 'The station is not announcing a song title right now.',
  detailsHeading: 'Stream details',
  addFavorite: 'Add to favorites',
  removeFavorite: 'Remove from favorites',
  untitled: 'Untitled',
  notYet: 'Not playing yet',
  paused: 'paused',
  convertedBadgeTitle: 'Live FFmpeg decoding (original file untouched)',
});

/** The words on the Wikipedia card's article menu and editor. */
export const NOW_PLAYING_WIKI_TEXT = Object.freeze({
  menu: 'Wikipedia article options',
  change: 'Change Wikipedia article\u2026',
  reset: 'Reset to automatic',
  chooseHeading: 'Choose a Wikipedia article',
  inputLabel: (subject) => (subject ? `Wikipedia article for ${subject}` : 'Wikipedia article'),
  placeholder: 'https://en.wikipedia.org/wiki/Crumb_(band) or Crumb (band)',
  hint: 'Paste an English Wikipedia link, or type the exact article title.',
  save: 'Save',
  cancel: 'Cancel',
  checking: 'Checking Wikipedia\u2026',
  notFound: (title) => `Wikipedia has no article named \u201c${title}\u201d. Check the link or the title.`,
  unreachable: 'Wikipedia could not be reached. Try again in a moment.',
  saveFailed: 'The article could not be saved. Try again.',
  credit: 'From Wikipedia (CC BY-SA)',
  creditChosen: 'From Wikipedia (CC BY-SA), article chosen by you',
});

/** The words on the meter customizer under the large meter. */
export const NOW_PLAYING_METER_TEXT = Object.freeze({
  toggle: 'Customize sound visualizer',
  toggleTitle: 'Change the sound meter\'s style, colors and bands',
  panel: 'Customize meter',
  style: 'Style',
  colors: 'Colors',
  bands: 'Bands',
  peakHold: 'Peak hold',
  on: 'On',
  off: 'Off',
  reset: 'Reset',
});

/* ---------------- Pure parts: what is shown ---------------- */

function browserHostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (_) { return ''; }
}

function browserNowPlayingItem(bState, browserLeading = false) {
  if (!bState || !bState.url) return null;
  if (!browserLeading && bState.playing_audio !== true) return null;
  return makeLiveBrowserItem(bState);
}

/** What kind of item it is, in a few words, or ''. */
export function kindText(item) {
  if (isWebBookmarkItem(item)) return 'Web Browser';
  const type = item?.type;
  const live = item?.delivery === 'live';
  if (isComputerItem(item)) {
    if (item._extra?.computer?.kind === 'Audiobook') return 'Audiobook';
    return type === 'video' ? 'Video' : 'Music';
  }
  if (type === 'radio') return 'Radio station';
  if (type === 'tv') return 'TV channel';
  if (item?.source === 'gpodder') return type === 'video' ? 'Video podcast' : 'Podcast';
  if (type === 'video') return live ? 'Live video' : 'Video';
  if (type === 'audio') return live ? 'Live audio' : 'Audio';
  return '';
}

/** Whether the item is the kind that can announce songs (live radio and
 *  live audio); for these the tab says so when none is announced. */
export function songApplies(item) {
  if (!item || isComputerItem(item)) return false;
  return item.type === 'radio' || (item.type === 'audio' && item.delivery === 'live');
}

function songCoverApplies(item) {
  return songApplies(item) && item.delivery !== 'on-demand' && item.source !== 'gpodder';
}

let regionNames = null;
let languageNames = null;

function displayName(kind, code) {
  try {
    if (kind === 'region') regionNames ||= new Intl.DisplayNames(['en'], { type: 'region' });
    else languageNames ||= new Intl.DisplayNames(['en'], { type: 'language' });
    const name = (kind === 'region' ? regionNames : languageNames).of(code);
    return typeof name === 'string' && name.toLowerCase() !== code.toLowerCase() ? name : '';
  } catch (_) {
    return '';
  }
}

/** A country as a name: a two-letter code ("DE") becomes "Germany";
 *  anything else is shown as the item has it. */
export function countryText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (/^[A-Za-z]{2}$/.test(text)) return displayName('region', text.toUpperCase()) || text.toUpperCase();
  return text;
}

/** Languages as names: codes ("fr") become "French", words are capitalized,
 *  at most four. */
export function languageText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  return text.split(/[,;/]/).map((part) => part.trim()).filter(Boolean).slice(0, 4).map((part) => {
    if (/^[A-Za-z]{2,3}$/.test(part)) {
      const name = displayName('language', part.toLowerCase());
      if (name) return name;
    }
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(', ');
}

/** "Under a minute", "12 min", "1 h 5 min", or '' for no time. */
export function elapsedText(ms) {
  if (!(ms >= 0)) return '';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'Under a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Milliseconds until the minute shown by elapsedText changes. */
export function msToNextMinute(ms) {
  const played = ms >= 0 ? ms : 0;
  return 60_000 - (played % 60_000);
}

/** The "Playing for" value: time with sound (the play clock), marked when
 *  nothing sounds now. */
export function playingForText(playedMs, playing) {
  if (playedMs === null || playedMs === undefined || !(playedMs >= 0)) {
    return playing ? elapsedText(0) : NOW_PLAYING_TEXT.notYet;
  }
  const text = elapsedText(playedMs);
  return playing ? text : `${text} (${NOW_PLAYING_TEXT.paused})`;
}

/** The song part: { show, title, text }. `title` is the announced song for
 *  this item ('' when none); `text` what the line says. */
export function songView(item, nowPlaying) {
  const title = item && !isComputerItem(item) && nowPlaying?.title && nowPlaying.itemId === item.id ? String(nowPlaying.title) : '';
  if (title) return { show: true, title, text: title };
  if (!songApplies(item)) return { show: false, title: '', text: '' };
  return { show: true, title: '', text: NOW_PLAYING_TEXT.noSong };
}

/** Whether a title is worth reading out: the star's rule (song-star.js), so
 *  the station's own name, the original name of a renamed favorite and text
 *  without letters are shown but not announced. `shown` is the item as the
 *  tab names it (withFavoriteName). */
export function announceable(title, shown) {
  if (!title || !shown) return false;
  return !stationSongBlock(title, shown);
}

function playedFormat(item, stream) {
  const facts = stream?.url && playedStreamOf(item.id, stream.url);
  if (facts?.width) return formatStreamQuality(facts);
  if (stream?.kind === 'hls') return formatStreamQuality(facts || { hls: true });
  const remembered = playedStreamOf(item.id);
  if (!stream && remembered?.width) return formatStreamQuality(remembered);
  if (!stream && (item.stream_kind === 'hls' || remembered?.hls)) return 'HLS';
  const codec = cleanCodec(stream?.codec);
  const bitrate = cleanBitrate(stream?.bitrate);
  if (!codec && !bitrate && (!stream || !(remembered?.hls || remembered?.width))) return stationStreamLabel(item);
  const plain = remembered?.hls || remembered?.width ? null : remembered;
  return formatStreamQuality({ codec: codec || plain?.codec, bitrate: bitrate || plain?.bitrate });
}

/** The stream details as [label, value] rows, in order; only what is known. */
export function detailRows(item, { stream = null, playedMs = null, playing = false, technical = false, levelling = null } = {}) {
  if (!item) return [];
  const rows = [];
  if (isComputerItem(item)) {
    const computer = item._extra?.computer || {};
    const { format = '', formatDetails, bitrate } = computer;
    const audio = item.type === 'audio';
    const legacyBitrate = audio ? / ([\d.,]+ kbps)$/u.exec(format)?.[1] : '';
    const baseFormat = legacyBitrate ? format.slice(0, -legacyBitrate.length).trimEnd() : format;
    const fileFormat = (audio && technical && formatDetails) || baseFormat;
    const length = entryDurationText(computer);
    if (levelling) rows.push(['Format', [fileFormat, levelling.text].filter(Boolean).join(' \u00b7 '), levelling.title]);
    else if (fileFormat) rows.push(['Format', fileFormat]);
    if (audio && (bitrate || legacyBitrate)) rows.push(['Bitrate', bitrate || legacyBitrate]);
    if (length) {
      const tooltip = durationTooltip(computer);
      rows.push(tooltip ? ['Length', length, tooltip] : ['Length', length]);
    }
    rows.push(['Source', 'Computer']);
    return rows;
  }
  if (isWebBookmarkItem(item)) {
    const info = item._extra?.browser || {};
    const site = info.site || browserHostOf(webItemUrl(item));
    rows.push(['Source', 'Browser']);
    if (site) rows.push(['Site', site]);
    if (info.artist) rows.push(['Channel / Artist', info.artist]);
    if (info.eqStatus === 'attached') rows.push(['Equalizer', 'Active']);
    else if (info.eqStatus === 'direct') {
      rows.push(['Equalizer', info.eqReason === 'drm' ? 'Direct (DRM stream)' : 'Direct (no CORS)']);
    }
    return rows;
  }
  const source = item.source === 'playlist' ? playlistBadgeName(item) : getSourceLabel(item.source);
  if (source) rows.push(['Source', source]);
  const kind = kindText(item);
  if (kind) rows.push(['Type', kind]);
  const format = playedFormat(item, stream);
  if (format) rows.push(['Format', format]);
  const country = countryText(item.country);
  if (country) rows.push(['Country', country]);
  const language = languageText(item.language);
  if (language) rows.push(['Language', language]);
  rows.push(['Playing for', playingForText(playedMs, playing)]);
  return rows;
}

/** The item as the lists show it: a renamed favorite under the user's name. */
export function shownItem(item, favorite, names) {
  return item && favorite ? withFavoriteName(item, names) : item;
}

/**
 * Everything the tab shows for one moment, from plain inputs. `item` is the
 * player's item (null: nothing loaded).
 */
export function nowPlayingView({
  item = null, favorite = false, names = new Map(), groups = null, nowPlaying = null,
  stream = null, playedMs = null, playing = false, part = null, technical = false, levelling = null,
} = {}) {
  if (!item) return { empty: true };
  const shown = shownItem(item, favorite, names);
  const name = (typeof shown.title === 'string' && shown.title.trim()) || NOW_PLAYING_TEXT.untitled;
  const categoryNames = favorite && groups
    ? (typeof groups.namesOf === 'function'
      ? groups.namesOf(item.id)
      : [groups.nameOf(groups.groupOf(item.id))].filter(Boolean))
    : [];
  const local = isComputerItem(item);
  const web = isWebBookmarkItem(item);
  const { artist, album, episodeTitle } = item._extra?.computer || {};
  const localSubtitle = item.type === 'audio' ? [artist, album].filter(Boolean).join(' \u00b7 ') : episodeTitle || '';
  const webInfo = item._extra?.browser || {};
  const webSubtitle = [webInfo.artist, webInfo.site].filter(Boolean).join(' \u00b7 ');
  return {
    empty: false,
    name,
    category: categoryNames.join(' \u00b7 '),
    kind: kindText(item),
    part: local ? localSubtitle : web ? webSubtitle : partLabel(item, part),
    favorite: favorite === true,
    initials: artworkInitials(name),
    hue: initialsHue(name),
    bookCover: !web && ((local && item._extra?.computer?.kind === 'Audiobook') || item.source === 'librivox'),
    videoPoster: !web && local && item.type === 'video',
    logo: !web && (item.type === 'radio' || item.type === 'tv'),
    song: songView(item, nowPlaying),
    rows: detailRows(item, { stream, playedMs, playing, technical, levelling }),
  };
}

/* ---------------- The tab ---------------- */

const DOTS_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false">'
  + '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

const chevronSvg = (points) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + `<polyline points="${points}"/></svg>`;

/** Labels of the arrows that page through a file's embedded pictures. */
export const NOW_PLAYING_ART_TEXT = Object.freeze({
  previous: 'Previous embedded image',
  next: 'Next embedded image',
  counter: (index, count) => `${index + 1} / ${count}`,
});

const STAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
  + '</svg>';

let lastLiveResume = { session: -1, itemId: '', target: null };

function defaultDeps() {
  return {
    doc: globalThis.document,
    win: globalThis.window,
    subscribe: appSubscribe,
    getCurrentItem: appCurrentItem,
    playItem, playComputerEntries, reportMissingComputerFile, reportOfflineComputerFolder,
    getPlaybackPosition: getCurrentPlaybackPosition,
    getPlaybackSession: null,
    seekToPosition,
    beginSeekScrub,
    endSeekScrub,
    listBookBookmarks,
    addBookBookmark,
    removeBookBookmark,
    onBookBookmarksChange,
    readBookResumeByKey,
    getBrowserState: appGetBrowserState,
    isBrowserLeadingBar: appIsBrowserLeadingBar,
    fetchBrowserState: appFetchBrowserState,
    subscribeBrowserState: appSubscribeBrowserState,
    getCurrentPart,
    getComputerLevellingDetails,
    isComputerPlaybackConverted,
    getNowPlaying: appNowPlaying,
    isPlaying: () => getState().isPlaying === true,
    isAdvancing: isMediaAdvancing,
    isSilent: isPlayerSilent,
    getSettings: () => getState().settings,
    getMode: () => getState().mode,
    saveSettings,
    isFavorite: appIsFavorite,
    getFavorites: () => getState().favorites || [],
    addFavorite: appAddFavorite,
    removeFavorite: appRemoveFavorite,
    favoriteNames: () => favoriteNamesSnapshot().names,
    favoriteGroups: favoriteGroupsSnapshot,
    signal: getAudioSignal(),
    starred: starredSongs,
    bindSongStar: appBindSongStar,
    createMeter: createPlayerMeter,
    createWaveform: createPlayerWaveform,
    playClock: appPlayClock,
    clipboard: globalThis.navigator?.clipboard,
    loadImage: loadArtworkImage,
    resolveArtwork: resolveArtworkRelay,
    customSourceFor: stationImageSourceFor,
    loadStationImages,
    playlistCoverSourceFor,
    onStationImagesChange: appOnStationImagesChange,
    getComputerLibrary: appGetComputerLibrary,
    subscribeComputerLibrary: appSubscribeComputerLibrary,
    playedStream: () => getState().currentStream,
    bestStream: (item, options) => createBestStreamStatus(item, options),
    fetchSongArtwork: globalThis.window?.WORLDMEDIA_PROXY ? fetchRadioSongArtwork : null,
    fetchWikipedia: globalThis.window?.WORLDMEDIA_PROXY ? fetchWikipediaSummary : null,
    getWikipediaOverride,
    setWikipediaOverride,
    removeWikipediaOverride,
    onWikipediaOverridesChange,
    // The same as pressing the tab's button in the top bar. If the tab was
    // hidden in Settings (for example Visualizer), re-enable it so the jump works.
    openMode: (mode) => {
      const settings = getState().settings;
      if (settings?.tabsShown?.[mode] === false) {
        saveSettings({ tabsShown: { ...(settings.tabsShown || {}), [mode]: true } });
      }
      globalThis.document?.querySelector?.(`.mode-btn[data-mode="${mode}"]`)?.click?.();
    },
    // The Visualizer behind the tab (modes/visualizer-backdrop.js), on the
    // app's own state; replaced in tests.
    attachBackdrop: (root, options) => attachVisualizerBackdrop(root, options),
    isBrowserPlaying: isBrowserPlayingAudio,
    reducedMotion: null,
    visualizerLoad: undefined,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
  };
}

// Issue #6: whether the last track's Wikipedia box was showing an entry (most
// tracks have one). The tab is rebuilt on every visit, so a fresh view uses
// this to keep the box's space while the entry for a new track loads, as it
// does when the tab stays open, instead of growing when the entry arrives and
// pushing everything up.
let wikiWasShown = true;

/**
 * Build the tab into `host`. Every dependency can be replaced (tests).
 * Returns { root, refresh, destroy, ... }; destroy leaves nothing behind.
 */
export function mountNowPlaying(host, options = {}) {
  const deps = { ...defaultDeps(), ...options };
  const { doc } = deps;
  const stops = [];
  let destroyed = false;

  function make(tag, className = '', attrs = null, text = null) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (attrs) for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    return node;
  }
  function append(parent, ...children) {
    for (const child of children) if (child) parent.appendChild(child);
    return parent;
  }
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  function listen(node, type, fn, opts) {
    node.addEventListener(type, fn, opts);
    stops.push(() => node.removeEventListener(type, fn, opts));
  }

  /* -- The shell -- */
  // Layers, back to front: the ambient tint (cover modes, no picture), the
  // blurred cover, the Visualizer (added only while it is wanted), the scrim,
  // the scrolling content, the Surprise bar docked at the bottom, and the
  // options button with its popover.
  const root = make('div', 'np-root');
  const tint = make('div', 'np-tint', { 'aria-hidden': 'true' });
  tint.hidden = true;
  const backdrop = make('div', 'np-backdrop', { 'aria-hidden': 'true' });
  const backdropImg = make('img', 'np-backdrop-img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  backdrop.hidden = true;
  append(backdrop, backdropImg);
  const scrim = make('div', 'np-scrim', { 'aria-hidden': 'true' });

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
    if (!item || destroyed || empty.hidden) return;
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
      if (!destroyed && !empty.hidden) setText(recentStatus, 'Could not start playback.');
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
    if (destroyed) return;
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
    const watchLibrary = localCards || isComputerItem(current);
    const snapshot = watchLibrary ? deps.getComputerLibrary?.() : null;
    if (watchLibrary && !stopLibrary && deps.subscribeComputerLibrary) {
      let lastArtGen = snapshot?.artGeneration ?? 0;
      stopLibrary = deps.subscribeComputerLibrary(next => {
        if (destroyed) return;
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

  const layout = make('div', 'np-layout');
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

  const info = make('div', 'np-info');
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
  const songArtBox = make('div', 'np-song-art');
  songArtBox.hidden = true;
  const songArtImg = make('img', 'np-song-art-img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
  const songArtFade = make('img', 'np-art-fade np-song-art-fade', { alt: '', 'aria-hidden': 'true', decoding: 'async', referrerpolicy: 'no-referrer' });
  songArtFade.hidden = true;
  append(songArtBox, songArtImg, songArtFade);
  // Says a new song once, politely; the visible line is not a live region,
  // so the tab opening or a title going away is never read out.
  const announcer = make('span', 'sr-only np-announce', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  append(song,
    make('h3', 'np-label', { id: 'np-song-heading' }, NOW_PLAYING_TEXT.songHeading),
    append(make('div', 'np-song-row'), songText,
      append(make('div', 'np-song-actions'), songStarBtn, copyBtn, copyStatus)),
    announcer);

  const bookmarkSection = make('section', 'np-bookmarks', { 'aria-labelledby': 'np-bookmarks-heading' });
  const bookmarkAdd = make('button', 'btn np-bookmark-add', { type: 'button' }, '+ Bookmark');
  const bookmarkResume = make('button', 'btn np-bookmark-resume', { type: 'button' });
  const bookExtrasBtn = make('button', 'btn np-book-extras-btn', {
    type: 'button',
    title: 'View or drop maps, artwork, and .cbz/.cbr files for this book',
  }, 'Media');
  const bookNotesBtn = make('button', 'btn np-book-notes-btn', {
    type: 'button',
    title: 'Add notes for this audiobook',
  }, 'Notes');
  const bookmarkStatus = make('span', 'np-bookmark-status', { role: 'status' });
  const bookmarkList = make('div', 'np-bookmark-list');
  append(bookmarkSection, append(make('div', 'np-bookmark-header'),
    make('h3', 'np-label', { id: 'np-bookmarks-heading' }, 'Bookmarks'),
    bookmarkAdd, bookmarkResume, bookExtrasBtn, bookNotesBtn, bookmarkStatus), bookmarkList);
  bookmarkSection.hidden = true;
  bookmarkResume.hidden = true;

  const meterBox = make('div', 'np-meter');
  const loudnessTopBar = make('div', 'np-meter-loudness-bar np-meter-loudness-bar-top', { 'aria-hidden': 'true' });
  const canvas = make('canvas', 'player-meter-canvas np-meter-canvas', { 'aria-hidden': 'true' });
  const loudnessBottomBar = make('div', 'np-meter-loudness-bar np-meter-loudness-bar-bottom', { 'aria-hidden': 'true' });
  const mutedLabel = make('span', 'np-meter-muted', {
    role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
  });
  const loudnessLabel = make('span', 'np-meter-loudness', {
    role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
  });
  // Customize meter: one small button under the meter opens a panel (closed
  // until asked) with the style, colors, bands and peak hold. Every control
  // saves at once; there is no Save button.
  const meterToggle = make('button', 'np-meter-toggle', {
    type: 'button', 'aria-expanded': 'false', 'aria-controls': 'np-meter-stylizer', title: NOW_PLAYING_METER_TEXT.toggleTitle,
    'aria-label': NOW_PLAYING_METER_TEXT.toggle,
  });
  meterToggle.innerHTML = '<svg width="20" height="12" viewBox="0 0 20 12" fill="currentColor" aria-hidden="true">'
    + '<circle cx="4" cy="6" r="1.6"/><circle cx="10" cy="6" r="1.6"/><circle cx="16" cy="6" r="1.6"/></svg>';
  const meterPanel = make('div', 'np-meter-stylizer', {
    id: 'np-meter-stylizer', role: 'group', 'aria-label': NOW_PLAYING_METER_TEXT.panel,
  });
  meterPanel.hidden = true;
  const meterStyleSelect = make('select', 'np-ms-select', { id: 'np-ms-style' });
  for (const option of METER_STYLE_OPTIONS) append(meterStyleSelect, make('option', '', { value: option.id }, option.label));
  // A group of toggle chips: [value, button] pairs, one pressed at a time.
  function chipGroup(labelId, entries) {
    const group = make('div', 'np-ms-chips', { role: 'group', 'aria-labelledby': labelId });
    const chips = entries.map(([value, label, swatch]) => {
      const chip = make('button', 'chip np-ms-chip', { type: 'button', 'aria-pressed': 'false' });
      if (swatch) {
        const dot = make('span', 'np-ms-swatch', { 'aria-hidden': 'true' });
        dot.style?.setProperty?.('--np-ms-swatch', swatch);
        append(chip, dot);
      }
      append(chip, make('span', '', null, label));
      append(group, chip);
      return [value, chip];
    });
    return { group, chips };
  }
  const meterPalettes = chipGroup('np-ms-colors-label',
    METER_PALETTE_OPTIONS.map((option) => [option.id, option.label, meterPaletteSwatch(option.id)]));
  const meterBands = chipGroup('np-ms-bands-label', METER_BAND_OPTIONS.map((count) => [count, String(count)]));
  const meterHolds = chipGroup('np-ms-peak-label',
    [[true, NOW_PLAYING_METER_TEXT.on], [false, NOW_PLAYING_METER_TEXT.off]]);
  const meterReset = make('button', 'btn np-ms-reset', { type: 'button' }, NOW_PLAYING_METER_TEXT.reset);
  const meterRow = (label, control) => append(make('div', 'np-ms-row'), label, control);
  append(meterPanel,
    meterRow(make('label', 'np-ms-label', { for: 'np-ms-style' }, NOW_PLAYING_METER_TEXT.style), meterStyleSelect),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-colors-label' }, NOW_PLAYING_METER_TEXT.colors), meterPalettes.group),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-bands-label' }, NOW_PLAYING_METER_TEXT.bands), meterBands.group),
    meterRow(make('span', 'np-ms-label', { id: 'np-ms-peak-label' }, NOW_PLAYING_METER_TEXT.peakHold), meterHolds.group),
    append(make('div', 'np-ms-actions'), meterReset));
  append(meterBox, loudnessTopBar, canvas, loudnessBottomBar,
    append(make('div', 'np-meter-bar'), mutedLabel, loudnessLabel, meterToggle), meterPanel);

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

  const wiki = make('section', 'np-wiki', { 'aria-labelledby': 'np-wiki-heading' });
  wiki.hidden = true;
  const wikiHeading = make('h3', 'np-label', { id: 'np-wiki-heading' });
  // The three-dot menu: choose another article for this topic, or go back to
  // the automatic one. Closed, it is one small button beside the heading.
  const wikiMenuBtn = make('button', 'np-wiki-menu-btn', {
    type: 'button',
    'aria-label': NOW_PLAYING_WIKI_TEXT.menu,
    title: NOW_PLAYING_WIKI_TEXT.menu,
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-controls': 'np-wiki-menu',
  });
  wikiMenuBtn.innerHTML = DOTS_SVG;
  const wikiMenu = make('div', 'np-wiki-menu', { id: 'np-wiki-menu', role: 'menu', 'aria-label': NOW_PLAYING_WIKI_TEXT.menu });
  wikiMenu.hidden = true;
  const wikiChangeItem = make('button', 'np-wiki-menu-item', { type: 'button', role: 'menuitem', tabindex: '-1' },
    NOW_PLAYING_WIKI_TEXT.change);
  const wikiResetItem = make('button', 'np-wiki-menu-item', { type: 'button', role: 'menuitem', tabindex: '-1' },
    NOW_PLAYING_WIKI_TEXT.reset);
  wikiResetItem.hidden = true;
  append(wikiMenu, wikiChangeItem, wikiResetItem);
  const wikiHeader = append(make('div', 'np-wiki-header'), wikiHeading, wikiMenuBtn, wikiMenu);
  // The editor: a link or an exact title, checked against Wikipedia before it is saved.
  const wikiEditor = make('form', 'np-wiki-editor', { novalidate: '' });
  wikiEditor.hidden = true;
  const wikiEditorLabel = make('label', 'np-wiki-editor-label', { for: 'np-wiki-input' });
  const wikiInput = make('input', 'np-wiki-input', {
    id: 'np-wiki-input',
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: '2048',
    placeholder: NOW_PLAYING_WIKI_TEXT.placeholder,
    'aria-describedby': 'np-wiki-editor-status',
  });
  const wikiEditorStatus = make('p', 'np-wiki-editor-status', { id: 'np-wiki-editor-status', role: 'status', 'aria-live': 'polite' });
  const wikiSave = make('button', 'btn np-wiki-save', { type: 'submit' }, NOW_PLAYING_WIKI_TEXT.save);
  const wikiCancel = make('button', 'btn np-wiki-cancel', { type: 'button' }, NOW_PLAYING_WIKI_TEXT.cancel);
  append(wikiEditor, wikiEditorLabel, wikiInput, wikiEditorStatus,
    append(make('div', 'np-wiki-editor-actions'), wikiCancel, wikiSave));
  const wikiBody = make('div', 'np-wiki-body', { tabindex: '0', role: 'region', 'aria-labelledby': 'np-wiki-heading' });
  const wikiCredit = make('p', 'np-wiki-credit', null, NOW_PLAYING_WIKI_TEXT.credit);
  append(wiki, wikiHeader, wikiEditor, wikiBody, wikiCredit);

  const infoHeadMain = append(make('div', 'np-info-head-main'),
    append(make('div', 'np-kind-row'), kind, shuffleBadge),
    append(make('div', 'np-heading-row'), title, fav, listBtn),
    category,
    part);
  const infoHead = append(make('div', 'np-info-head'), infoHeadMain, songArtBox);
  append(info,
    infoHead,
    song,
    bookmarkSection,
    meterBox,
    details,
    wiki);
  append(layout, art, info);
  // The full-width waveform and Surprise bar are docked at the bottom of the
  // tab, under the content (which alone scrolls in a short window). Surprise
  // me is hidden by default until enabled in Now Playing options.
  const wideWaveformBar = make('div', 'np-wide-waveform');
  wideWaveformBar.hidden = true;
  const wfCurrent = make('span', 'np-wf-time np-wf-current', null, '--:--');
  const wfWrap = make('div', 'np-wf-wrap');
  const wfCanvas = make('canvas', 'np-wf-canvas', { width: '640', height: '40', 'aria-hidden': 'true' });
  const wfSeek = make('input', 'np-wf-seek', {
    type: 'range', min: '0', max: '100', step: 'any', value: '0', 'aria-label': 'Seek position',
  });
  wfSeek.disabled = true;
  const wfHoverCard = make('div', 'waveform-hover-card', { 'aria-hidden': 'true' });
  wfHoverCard.hidden = true;
  append(wfWrap, wfCanvas, wfSeek, wfHoverCard);
  const wfDuration = make('button', 'np-wf-time np-wf-duration duration-toggle', { type: 'button' }, '--:--');
  stops.push(bindDurationToggle(wfDuration, syncWideWaveform));
  append(wideWaveformBar, wfCurrent, wfWrap, wfDuration);

  const surpriseToggle = make('input', 'switch', { type: 'checkbox', role: 'switch', 'aria-controls': 'np-surprise-area' });
  const surpriseArea = make('div', 'np-surprise-area', { id: 'np-surprise-area', role: 'group', 'aria-label': 'Surprise me controls' });
  const surpriseBar = append(make('div', 'np-surprise'),
    append(make('label', 'np-surprise-toggle'), surpriseToggle, make('span', '', null, 'Surprise me')),
    surpriseArea);
  let surprise = null;
  let wideVisible = false;
  function syncSurprise() {
    const settings = deps.getSettings();
    const hasSources = enabledSurpriseSources(settings).length > 0;
    const shown = hasSources && settings.nowPlayingShowSurprise === true;
    const expanded = shown && settings.nowPlayingSurprise === true;
    surpriseBar.hidden = !shown;
    surpriseBar.classList.toggle('is-active', expanded);
    surpriseToggle.checked = expanded;
    surpriseArea.hidden = !expanded;
    surpriseToggle.setAttribute('aria-expanded', String(expanded));
    if (shown) {
      if (surprise) surprise.syncSettings();
      else surprise = mountSurprise(surpriseArea, deps);
    } else {
      surprise?.destroy();
      surprise = null;
      if (settings.nowPlayingSurprise === true && settings.nowPlayingShowSurprise !== true) {
        deps.saveSettings({ nowPlayingSurprise: false });
      }
    }
  }
  listen(surpriseToggle, 'change', () => {
    const on = surpriseToggle.checked;
    deps.saveSettings({ nowPlayingSurprise: on });
    syncSurprise();
    if (on) surprise?.start?.();
  });
  stops.push(() => surprise?.destroy());

  const reducedMotion = () => (typeof deps.reducedMotion === 'function'
    ? deps.reducedMotion() === true
    : prefersReducedMotion(deps.win));
  // The Wikipedia helpers below are declared further down; the options panel
  // may ask about them only once they exist.
  let wikiReady = false;
  const npOptions = createNowPlayingOptions({
    doc,
    getSettings: deps.getSettings,
    saveSettings: deps.saveSettings,
    previewSlider: (key) => {
      if (key === 'nowPlayingCoverLevel') syncCoverOpacity();
      if (key === 'nowPlayingBackgroundBlur') syncBackdropBlur();
      if (key === 'nowPlayingVisualizerLevel') detachBackdrop?.refresh?.();
      if (key === 'nowPlayingArtFxStrength') syncArtFx();
    },
    openMode: deps.openMode,
    reducedMotion,
    visualizerPlaying: () => nowPlayingVisualizerWanted({
      settings: deps.getSettings(), isPlaying: deps.isPlaying(), currentItem: deps.getCurrentItem(),
    }, { browserPlaying: deps.isBrowserPlaying?.() === true, reducedMotion: reducedMotion() }),
    // "Change Wikipedia article..." in the panel, for when no article was
    // found automatically (so the card itself is not there to use).
    canChangeWikipedia: () => wikiReady && canChangeWiki(),
    changeWikipedia: ({ returnTo } = {}) => { if (wikiReady) openWikiEditor({ returnTo }); },
  });
  stops.push(() => npOptions.destroy());

  const scroller = make('div', 'np-scroll');
  append(scroller, empty, layout);
  append(root, tint, backdrop, scrim, scroller, wideWaveformBar, surpriseBar, npOptions.button, npOptions.panel);
  host.appendChild(root);

  /* -- State kept between renders -- */
  let current = null; // the player's item shown now
  let factsKey = '';
  let lastSong = deps.getNowPlaying?.()?.title || ''; // never announced on opening
  let tick = null;
  let copyTimer = null;
  let bookmarkTimer = null;
  let bookKey = '';
  let bookEntryId = '';
  let bookmarkFile = null;
  let bookExtrasAbort = null;
  let bookmarkRevision = 0;
  let savedResume = null;
  let picture = { key: '', abort: null };
  let wikiState = { key: '', abort: null };
  let best = null;
  let bestFor = null; // { id, auto } the "Better stream" line was made for

  const activeItem = () => deps.getCurrentItem()
    || browserNowPlayingItem(deps.getBrowserState?.(), Boolean(deps.isBrowserLeadingBar?.()));
  const favorite = (item) => Boolean(item && deps.isFavorite(item.id));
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
    if (destroyed || !settings?.nowPlayingArtFx || settings.nowPlayingArtFx === 'off'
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
    import('./now-playing-art-fx.js').then(({ createArtFx }) => {
      if (destroyed || generation !== fxGeneration) return;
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
        if (!destroyed && artImg.classList.contains('loaded')) {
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
      if (destroyed || !artCycle.base || key !== artCycleKey()) return;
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
    art.classList.toggle('is-logo', current?.type === 'radio' && !picture.showingSong);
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
    const currentLookup = () => !signal.aborted && !destroyed && picture === owner;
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
      if (destroyed || picture !== mine || controller.signal.aborted) return;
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
    if (copyItem !== current?.id || copyTitle !== songPart.title) {
      copyItem = current?.id;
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
      isComputerItem(current)
      && deps.getSettings().showTechnicalDetails === true
      && deps.isComputerPlaybackConverted(current.id),
    );
    convertedCopy.hidden = !showConverted;
    if (showConverted) {
      const compId = current._extra?.computer?.id;
      const libEntry = compId ? deps.getComputerLibrary?.()?.items?.find?.((entry) => entry.id === compId) || null : null;
      const activeAudioTrack = typeof deps.getActiveAudioTrack === 'function'
        ? deps.getActiveAudioTrack(current.id)
        : (libEntry?.audio_tracks?.find?.((track) => track?.selected)
          || libEntry?.audio_tracks?.find?.((track) => track?.default)
          || null);
      const conversion = describeComputerConversion(current, { activeAudioTrack, entry: libEntry });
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

  /* -- Wikipedia card -- */
  // wikiTopic: what the card is about now ({ key, subject, auto, override, spec, fetchKey });
  // wikiShowing: a summary is in the card; wikiChosen: that summary is the user's choice;
  // wikiEdit: the open editor ({ key, subject, abort, returnTo }) or null.
  let wikiTopic = null;
  let wikiShowing = false;
  let wikiChosen = false;
  // A fresh view can reserve space only while the lookup is outstanding.
  let wikiPending = false;
  let wikiEdit = null;
  let wikiPrefill = null; // a summary already checked by Save, shown without a second request
  let wikiMenuOutsideStop = null;
  const wikiEnabled = () => deps.getSettings?.()?.nowPlayingWikipedia !== false;
  const containsNode = (node, target) => Boolean(target && (node === target
    || (typeof node?.contains === 'function' && node.contains(target))));
  const focusedNode = () => doc?.activeElement || null;

  /** The topic for `item`: its automatic lookup, or media:<id> when it has none. */
  function wikiTopicFor(item) {
    if (!item || isWebBookmarkItem(item)) return null;
    const shown = shownItem(item, favorite(item), deps.favoriteNames());
    const auto = wikipediaQueryFor(item, deps.getNowPlaying?.(), shown);
    const key = auto?.cacheKey || (typeof item.id === 'string' && item.id ? `media:${item.id}` : '');
    if (!key) return null;
    const subject = auto?.subject || shown?.title || item.title || '';
    let override = null;
    try { override = deps.getWikipediaOverride?.(key) || null; } catch (_) { override = null; }
    if (override?.title) {
      return {
        key, subject, auto, override,
        spec: { ...(auto || { query: override.title, subject: override.title }), cacheKey: key, overrideTitle: override.title },
        fetchKey: `${key}\n${override.title}`,
      };
    }
    return { key, subject, auto, override: null, spec: auto, fetchKey: auto ? key : '' };
  }

  function canChangeWiki() {
    const item = activeItem();
    return !destroyed && wikiEnabled() && typeof deps.fetchWikipedia === 'function'
      && typeof deps.setWikipediaOverride === 'function' && Boolean(wikiTopicFor(item));
  }

  /** Menu button, menu items, body and credit for the card's current state. */
  function syncWikiChrome() {
    const editing = Boolean(wikiEdit);
    // Held space keeps the button's room too (it cannot be seen or reached).
    wikiMenuBtn.hidden = (!wikiShowing && !wikiPending) || editing;
    if (wikiMenuBtn.hidden) closeWikiMenu();
    wikiResetItem.hidden = !wikiTopic?.override;
    wikiBody.hidden = !wikiShowing && !wikiPending;
    wikiCredit.hidden = !wikiShowing && !wikiPending;
    wiki.classList.toggle('is-pending', wikiPending);
    setText(wikiCredit, wikiChosen ? NOW_PLAYING_WIKI_TEXT.creditChosen : NOW_PLAYING_WIKI_TEXT.credit);
    wiki.classList.toggle('is-editing', editing);
    wiki.classList.toggle('is-chosen', wikiShowing && wikiChosen);
  }

  function emptyWiki() {
    wikiShowing = false;
    wikiChosen = false;
    wikiPending = false;
    wikiBody.replaceChildren();
    if (wikiEdit) {
      // The editor stays open (it was opened for a topic with no entry).
      setText(wikiHeading, NOW_PLAYING_WIKI_TEXT.chooseHeading);
      wiki.hidden = false;
    } else {
      wiki.hidden = true;
      setText(wikiHeading, '');
    }
    syncWikiChrome();
  }

  let stopWikiLeaving = null;
  // Fades out like the video dock (240 ms, 260 ms fallback timer) instead of
  // jolting the layout; at once with reduced motion or when asked.
  function hideWiki(smooth = true) {
    // Leaving the tab is not a track without an entry.
    if (!destroyed) wikiWasShown = false;
    // Nothing was drawn in a held space, so it goes at once.
    if (!smooth || wiki.hidden || wikiPending || reducedMotion() || wikiEdit) {
      stopWikiLeaving?.();
      emptyWiki();
      return;
    }
    if (stopWikiLeaving) return;
    closeWikiMenu();
    const finish = () => {
      if (stopWikiLeaving !== cancel) return;
      cancel();
      emptyWiki();
    };
    const onEnd = (event) => {
      if (event.target === wiki && event.propertyName === 'opacity') finish();
    };
    const cancel = () => {
      stopWikiLeaving = null;
      deps.clearTimer(timer);
      wiki.removeEventListener('transitionend', onEnd);
      wiki.classList.remove('is-leaving');
    };
    stopWikiLeaving = cancel;
    const timer = deps.setTimer(finish, 260);
    wiki.addEventListener('transitionend', onEnd);
    wiki.classList.add('is-leaving');
  }

  function clearWiki() {
    wikiPrefill = null;
    wikiState.abort?.abort();
    wikiState = { key: '', abort: null };
    hideWiki(false);
  }

  function wikiParagraphs(summary) {
    return Array.isArray(summary?.paragraphs)
      ? summary.paragraphs.filter(text => typeof text === 'string' && text.trim()) : [];
  }

  function startWikiTimeout(controller, expire) {
    const { signal } = controller;
    const stop = () => {
      deps.clearTimer(timer);
      signal.removeEventListener('abort', stop);
    };
    const timer = deps.setTimer(() => {
      if (signal.aborted || destroyed) return;
      controller.abort();
      expire();
    }, 8000);
    signal.addEventListener('abort', stop, { once: true });
    return () => { if (!signal.aborted) stop(); };
  }

  function renderWikiSummary(summary, chosen = false) {
    const paragraphs = wikiParagraphs(summary);
    if (!paragraphs.length) {
      hideWiki();
      return;
    }
    stopWikiLeaving?.();
    setText(wikiHeading, `About ${summary.title}`);
    wikiBody.replaceChildren(...paragraphs.map((text) => make('p', 'np-wiki-paragraph', null, text)));
    wikiBody.scrollTop = 0;
    wikiShowing = true;
    wikiChosen = Boolean(chosen);
    wikiPending = false;
    wikiWasShown = true;
    wiki.hidden = false;
    syncWikiChrome();
  }

  function holdWikiSpace(topic) {
    wikiPending = true;
    setText(wikiHeading, `About ${topic.spec?.subject || ''}`);
    wikiBody.replaceChildren();
    wiki.hidden = false;
    syncWikiChrome();
  }

  function syncWiki(item) {
    const enabled = wikiEnabled();
    if (!enabled || !item || isWebBookmarkItem(item) || typeof deps.fetchWikipedia !== 'function') {
      wikiTopic = null;
      closeWikiEditor();
      clearWiki();
      return;
    }
    if (hidden()) {
      if ((wikiState.abort && item.id !== wikiState.itemId) || wikiTopicFor(item)?.fetchKey !== wikiTopic?.fetchKey) {
        wikiTopic = null;
        closeWikiEditor();
        clearWiki();
      }
      return;
    }
    const topic = wikiTopicFor(item);
    if (topic?.key !== wikiTopic?.key) {
      closeWikiMenu();
      closeWikiEditor();
    }
    wikiTopic = topic;
    syncWikiChrome();
    if (!topic?.spec) {
      clearWiki();
      return;
    }
    if (topic.fetchKey === wikiState.key && item.id === wikiState.itemId) return;
    wikiState.abort?.abort();
    stopWikiLeaving?.();
    const chosen = Boolean(topic.override);
    if (wikiPrefill?.fetchKey === topic.fetchKey) {
      const { summary } = wikiPrefill;
      wikiPrefill = null;
      wikiState = { key: topic.fetchKey, itemId: item.id, abort: null };
      renderWikiSummary(summary, chosen);
      return;
    }
    wikiPrefill = null;
    if ((wiki.hidden || wikiPending) && wikiWasShown && !wikiEdit) holdWikiSpace(topic);
    const controller = new AbortController();
    const mine = { key: topic.fetchKey, itemId: item.id, abort: controller };
    wikiState = mine;
    // Keep the last article during a switch, but bound even an unresponsive
    // transport. Superseded requests must never clear the next track's card.
    const stopTimeout = startWikiTimeout(controller, () => {
      if (wikiState !== mine) return;
      mine.abort = null;
      hideWiki(false);
    });
    async function lookup() {
      let summary = null;
      try {
        summary = await deps.fetchWikipedia(topic.spec, { signal: controller.signal });
      } catch (_) {
        // A failed or cancelled lookup has no article to display.
      } finally {
        stopTimeout();
      }
      if (destroyed || wikiState !== mine || controller.signal.aborted) return;
      mine.abort = null;
      renderWikiSummary(summary, chosen);
    }
    void lookup();
  }

  /* -- The article menu (three dots) -- */
  const wikiMenuItems = () => [wikiChangeItem, wikiResetItem].filter((node) => !node.hidden);
  const wikiMenuOpen = () => !wikiMenu.hidden;

  function openWikiMenu() {
    if (destroyed || wikiMenuOpen() || wikiMenuBtn.hidden) return;
    syncWikiChrome();
    wikiMenu.hidden = false;
    wikiMenuBtn.setAttribute('aria-expanded', 'true');
    wikiMenuBtn.classList.add('is-open');
    wikiMenuItems()[0]?.focus?.();
    if (typeof doc?.addEventListener === 'function') {
      const onPointer = (event) => {
        if (containsNode(wikiMenu, event.target) || containsNode(wikiMenuBtn, event.target)) return;
        closeWikiMenu();
      };
      doc.addEventListener('pointerdown', onPointer, true);
      wikiMenuOutsideStop = () => doc.removeEventListener('pointerdown', onPointer, true);
    }
  }

  function closeWikiMenu({ restoreFocus = false } = {}) {
    if (!wikiMenuOpen()) return;
    wikiMenu.hidden = true;
    wikiMenuBtn.setAttribute('aria-expanded', 'false');
    wikiMenuBtn.classList.remove('is-open');
    wikiMenuOutsideStop?.();
    wikiMenuOutsideStop = null;
    if (restoreFocus && !wikiMenuBtn.hidden) wikiMenuBtn.focus?.();
  }

  listen(wikiMenuBtn, 'click', () => {
    if (wikiMenuOpen()) closeWikiMenu();
    else openWikiMenu();
  });
  listen(wikiMenuBtn, 'keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault?.();
      openWikiMenu();
      const items = wikiMenuItems();
      (event.key === 'ArrowUp' ? items.at(-1) : items[0])?.focus?.();
    } else if (event.key === 'Escape' && wikiMenuOpen()) {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeWikiMenu({ restoreFocus: true });
    }
  });
  listen(wikiMenu, 'keydown', (event) => {
    const items = wikiMenuItems();
    const index = items.indexOf(focusedNode());
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeWikiMenu({ restoreFocus: true });
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault?.();
      if (!items.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus?.();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault?.();
      if (!items.length) return;
      (event.key === 'Home' ? items[0] : items.at(-1))?.focus?.();
    } else if (event.key === 'Tab') {
      closeWikiMenu();
    }
  });
  listen(wikiMenu, 'focusout', (event) => {
    const next = event.relatedTarget;
    if (!next || containsNode(wikiMenu, next) || next === wikiMenuBtn) return;
    closeWikiMenu();
  });
  listen(wikiChangeItem, 'click', () => {
    closeWikiMenu();
    openWikiEditor({ returnTo: wikiMenuBtn });
  });
  listen(wikiResetItem, 'click', () => {
    closeWikiMenu({ restoreFocus: true });
    resetWikiArticle();
  });

  /** Back to the automatic article for the topic shown now. */
  function resetWikiArticle() {
    const key = wikiTopic?.key;
    if (!key || !wikiTopic.override) return;
    try { deps.removeWikipediaOverride?.(key); } catch (_) { /* the card still resyncs */ }
    syncWiki(current);
  }

  /* -- The article editor -- */
  function showWikiEditorStatus(text, error = false) {
    setText(wikiEditorStatus, text);
    wikiEditor.classList.toggle('is-error', error);
    if (error) wikiInput.setAttribute('aria-invalid', 'true');
    else wikiInput.removeAttribute('aria-invalid');
  }

  function setWikiEditorBusy(busy) {
    wikiSave.disabled = busy;
    wikiEditor.classList.toggle('is-busy', busy);
    if (busy) wikiEditor.setAttribute('aria-busy', 'true');
    else wikiEditor.removeAttribute('aria-busy');
  }

  function openWikiEditor({ returnTo = null } = {}) {
    if (destroyed || !wikiEnabled()) return;
    const item = activeItem();
    const topic = wikiTopic && wikiTopic.key === wikiTopicFor(item)?.key ? wikiTopic : wikiTopicFor(item);
    if (!topic) return;
    if (!wikiTopic) wikiTopic = topic;
    closeWikiMenu();
    if (stopWikiLeaving) hideWiki(false);
    // The editor is shown, so a held (unseen) space becomes a visible box.
    wikiPending = false;
    wikiEdit?.abort?.abort();
    wikiEdit = { key: topic.key, subject: topic.subject, abort: null, returnTo };
    wikiInput.value = topic.override?.url || '';
    setText(wikiEditorLabel, NOW_PLAYING_WIKI_TEXT.inputLabel(topic.subject));
    showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.hint);
    setWikiEditorBusy(false);
    wikiEditor.hidden = false;
    if (!wikiShowing) setText(wikiHeading, NOW_PLAYING_WIKI_TEXT.chooseHeading);
    wiki.hidden = false;
    syncWikiChrome();
    wikiInput.focus?.();
    wikiInput.select?.();
    wiki.scrollIntoView?.({ block: 'nearest' });
  }

  function closeWikiEditor({ restoreFocus = false } = {}) {
    if (!wikiEdit) return;
    const edit = wikiEdit;
    const hadFocus = containsNode(wikiEditor, focusedNode());
    wikiEdit = null;
    edit.abort?.abort();
    wikiEditor.hidden = true;
    setWikiEditorBusy(false);
    showWikiEditorStatus('');
    if (!wikiShowing) emptyWiki();
    else syncWikiChrome();
    if (destroyed || (!restoreFocus && !hadFocus)) return;
    const target = !wiki.hidden && !wikiMenuBtn.hidden ? wikiMenuBtn : edit.returnTo;
    if (target && !target.hidden) target.focus?.();
  }

  async function saveWikiEditor() {
    const edit = wikiEdit;
    if (!edit || edit.abort) return;
    if (!wikiEnabled() || wikiTopicFor(activeItem())?.key !== edit.key) {
      closeWikiEditor();
      return;
    }
    const { target, error } = checkWikipediaTarget(wikiInput.value);
    if (!target) {
      showWikiEditorStatus(error, true);
      wikiInput.focus?.();
      return;
    }
    const controller = new AbortController();
    edit.abort = controller;
    setWikiEditorBusy(true);
    showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.checking);
    const stopTimeout = startWikiTimeout(controller, () => {
      if (wikiEdit !== edit) return;
      edit.abort = null;
      setWikiEditorBusy(false);
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.unreachable, true);
    });
    let summary = null;
    let failed = false;
    try {
      summary = await deps.fetchWikipedia(
        { query: target.title, subject: target.title, cacheKey: edit.key, overrideTitle: target.title },
        { signal: controller.signal },
      );
    } catch (_) {
      failed = true;
    } finally {
      stopTimeout();
    }
    if (destroyed || wikiEdit !== edit || controller.signal.aborted) return;
    edit.abort = null;
    setWikiEditorBusy(false);
    if (!wikiEnabled() || wikiTopicFor(activeItem())?.key !== edit.key) {
      closeWikiEditor();
      return;
    }
    if (failed) {
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.unreachable, true);
      return;
    }
    if (!wikiParagraphs(summary).length) {
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.notFound(target.title), true);
      wikiInput.focus?.();
      return;
    }
    // Shown at once: the card does not ask Wikipedia a second time.
    wikiPrefill = { fetchKey: `${edit.key}\n${target.title}`, summary };
    let saved = null;
    try { saved = deps.setWikipediaOverride?.(edit.key, target); } catch (_) { saved = null; }
    if (!saved?.ok) {
      wikiPrefill = null;
      showWikiEditorStatus(NOW_PLAYING_WIKI_TEXT.saveFailed, true);
      return;
    }
    if (wikiEdit !== edit) return;
    syncWiki(current);
    wikiPrefill = null;
    closeWikiEditor({ restoreFocus: true });
  }

  listen(wikiEditor, 'submit', (event) => {
    event.preventDefault?.();
    void saveWikiEditor();
  });
  listen(wikiCancel, 'click', () => closeWikiEditor({ restoreFocus: true }));
  listen(wikiEditor, 'keydown', (event) => {
    if (event.key !== 'Escape' || !wikiEdit) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    closeWikiEditor({ restoreFocus: true });
  });
  if (typeof deps.onWikipediaOverridesChange === 'function') {
    const stop = deps.onWikipediaOverridesChange(() => {
      if (!destroyed) syncWiki(current);
    });
    if (typeof stop === 'function') stops.push(stop);
  }
  syncWikiChrome();
  wikiReady = true;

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

  function hidden() {
    return doc?.visibilityState === 'hidden';
  }

  let loudnessEventState = null;

  function isLoudnessEngaged() {
    if (typeof deps.isLoudness === 'function') return Boolean(deps.isLoudness());
    if (typeof loudnessEventState === 'boolean') return loudnessEventState;
    return loudnessStatus(deps.getSettings?.() || {}).enabled;
  }

  function syncMeter() {
    if (hidden()) return;
    const bState = deps.getBrowserState?.();
    const muted = isWebBookmarkItem(current)
      ? Boolean(bState?.playing_audio && bState?.muted)
      : Boolean(current && deps.isPlaying() && deps.isAdvancing() && deps.isSilent());
    // Mute always overrides Loudness: never show a hybrid Mute + Loudness state.
    const loudness = Boolean(current && !muted && isLoudnessEngaged());
    setText(mutedLabel, muted ? 'Muted' : '');
    setText(loudnessLabel, loudness ? 'Loudness' : '');
    meterBox.classList.toggle('is-loudness', loudness);
    meter?.setMuted?.(muted);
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
    const tinted = display.cover && Boolean(current) && !picture;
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

  function clearTick() {
    if (tick !== null) deps.clearTimer(tick);
    tick = null;
  }

  // One timer, only while the clock counts (the media really advances) and
  // the window is shown: it moves the "Playing for" line on when its minute
  // changes. Buffering stops the clock, and with it this timer.
  function syncTick() {
    clearTick();
    if (destroyed || !current || isComputerItem(current) || hidden()) return;
    if (!deps.playClock.running || deps.playClock.itemId !== current.id) return;
    const played = deps.playClock.played(current.id);
    tick = deps.setTimer(() => {
      tick = null;
      if (destroyed) return;
      renderFacts(view().rows || []);
      syncTick();
    }, msToNextMinute(played ?? 0) + 50);
  }

  function liveBookPosition() {
    const live = deps.getPlaybackPosition();
    return live && live.itemId === bookmarkFile && Number.isFinite(live.position) && live.position >= 0
      ? live.position : null;
  }

  function clearSavedResume() {
    savedResume = null;
    if (sharedResumeSession() != null && lastLiveResume.itemId === bookmarkFile) {
      lastLiveResume = { ...lastLiveResume, target: null };
    }
  }

  function sharedResumeSession() {
    if (typeof deps.getPlaybackSession === 'function') {
      const value = deps.getPlaybackSession();
      return Number.isFinite(value) ? value : null;
    }
    return deps.getCurrentItem === appCurrentItem ? getPlaybackActionCount() : null;
  }

  function syncResume() {
    const pos = savedResume ? liveBookPosition() : null;
    if (pos != null && savedResume && Math.abs(savedResume.position - pos) <= 5) clearSavedResume();
    bookmarkResume.hidden = pos == null || !savedResume || savedResume.itemId !== bookmarkFile;
    if (!bookmarkResume.hidden) setText(bookmarkResume, `Resume ${durationText(savedResume.position)}`);
  }

  function renderBookmarks() {
    bookmarkRevision++;
    const marks = bookKey ? deps.listBookBookmarks(bookKey).filter(mark => mark.fileId === bookmarkFile) : [];
    bookmarkList.replaceChildren(...marks.map(mark => {
      const time = durationText(mark.position);
      const jump = make('button', 'np-bookmark-jump', {
        type: 'button', title: mark.label ? `${time} - ${mark.label}` : time,
        'aria-label': `Jump to bookmark at ${time}`,
      });
      jump.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">'
        + '<path d="M4 2h8v12l-4-3-4 3z"/></svg>';
      append(jump, make('span', '', null, time));
      const remove = make('button', 'np-bookmark-remove', {
        type: 'button', 'aria-label': `Remove bookmark at ${time}`,
      });
      remove.innerHTML = '&#215;';
      jump.addEventListener('click', () => {
        if (!destroyed && deps.getCurrentItem()?.id === mark.fileId) {
          deps.seekToPosition(mark.position);
          syncResume();
        }
      });
      remove.addEventListener('click', () => {
        if (!destroyed && deps.getCurrentItem()?.id === mark.fileId) {
          const revision = bookmarkRevision;
          deps.removeBookBookmark(bookKey, mark.id);
          if (revision === bookmarkRevision) renderBookmarks();
          bookmarkAdd.focus?.();
        }
      });
      return append(make('span', 'np-bookmark-chip'), jump, remove);
    }));
    syncWideBookmarks();
  }

  function clearBookmarkStatus() {
    if (bookmarkTimer !== null) deps.clearTimer(bookmarkTimer);
    bookmarkTimer = null;
    setText(bookmarkStatus, '');
  }

  function syncBook(item) {
    const comp = isComputerItem(item) ? item._extra?.computer : null;
    const nextKey = comp?.kind === 'Audiobook' ? comp.bookKey || '' : '';
    const nextFile = nextKey ? item.id : null;
    if (nextKey !== bookKey || nextFile !== bookmarkFile) {
      clearBookmarkStatus();
      if (nextFile !== bookmarkFile) {
        const session = sharedResumeSession();
        if (nextFile && session != null && lastLiveResume.session === session && lastLiveResume.itemId === nextFile) {
          savedResume = lastLiveResume.target;
        } else {
          const saved = nextFile && deps.readBookResumeByKey(nextKey, nextFile);
          const live = nextFile ? deps.getPlaybackPosition() : null;
          const livePos = live && live.itemId === nextFile && Number.isFinite(live.position) ? live.position : null;
          const rollingCheckpoint = saved && livePos != null && livePos >= saved.position && livePos - saved.position <= 20;
          savedResume = saved && saved.fileId === nextFile && !rollingCheckpoint
            ? { itemId: nextFile, position: saved.position } : null;
          if (nextFile && session != null) {
            lastLiveResume = { session, itemId: nextFile, target: savedResume };
          }
        }
      }
      bookKey = nextKey;
      bookEntryId = nextKey ? (comp?.entryId || item.id.replace(/^computer:/, '')) : '';
      bookmarkFile = nextFile;
      bookmarkSection.hidden = !bookKey;
      syncBookNotesBtn();
      setText(bookExtrasBtn, 'Media');
      bookExtrasAbort?.abort();
      bookExtrasAbort = null;
      if (bookKey && bookEntryId && globalThis.location?.origin?.startsWith?.('http')) {
        const controller = new AbortController();
        bookExtrasAbort = controller;
        listComputerBookExtras({ entryId: bookEntryId, bookKey }, { signal: controller.signal })
          .then((data) => {
            if (destroyed || controller.signal.aborted) return;
            const count = Array.isArray(data?.items) ? data.items.length : 0;
            if (count > 0) setText(bookExtrasBtn, `Media (${count})`);
          })
          .catch(() => {});
      }
      renderBookmarks();
      if (bookKey) {
        doc.addEventListener?.('timeupdate', syncResume, { capture: true });
        doc.addEventListener?.('seeked', syncResume, { capture: true });
      } else {
        stopResumeUpdates();
      }
    }
    syncResume();
  }

  listen(bookmarkAdd, 'click', () => {
    const item = deps.getCurrentItem();
    if (!bookKey || item?.id !== bookmarkFile) return;
    const position = liveBookPosition();
    if (position == null) return;
    const chapters = normalizeChapters(item._extra.computer.chapters);
    const label = chapters[chapterIndexAt(chapters, position)]?.title || '';
    const revision = bookmarkRevision;
    const saved = deps.addBookBookmark(bookKey, { fileId: item.id, position, label });
    if (revision === bookmarkRevision) renderBookmarks();
    clearBookmarkStatus();
    setText(bookmarkStatus, saved === null ? 'Could not save bookmark' : `Bookmarked ${durationText(position)}`);
    bookmarkTimer = deps.setTimer(clearBookmarkStatus, 2500);
  });
  listen(bookmarkResume, 'click', () => {
    if (bookKey && !bookmarkResume.hidden && deps.getCurrentItem()?.id === bookmarkFile) {
      const position = savedResume.position;
      clearSavedResume();
      deps.seekToPosition(position);
      syncResume();
    }
  });
  listen(bookExtrasBtn, 'click', () => {
    if (!bookKey) return;
    const item = deps.getCurrentItem();
    openBookReader({
      doc,
      bookKey,
      entryId: bookEntryId,
      bookTitle: item?.title || 'Audiobook',
      opener: bookExtrasBtn,
      onCountChange: (count) => setText(bookExtrasBtn, count > 0 ? `Media (${count})` : 'Media'),
    });
  });
  listen(bookExtrasBtn, 'dragover', (event) => event.preventDefault());
  listen(bookExtrasBtn, 'drop', (event) => {
    event.preventDefault();
    const dropped = event.dataTransfer?.files;
    if (!bookKey || !dropped?.length) return;
    const item = deps.getCurrentItem();
    const reader = openBookReader({
      doc,
      bookKey,
      entryId: bookEntryId,
      bookTitle: item?.title || 'Audiobook',
      opener: bookExtrasBtn,
      onCountChange: (count) => setText(bookExtrasBtn, count > 0 ? `Media (${count})` : 'Media'),
    });
    void reader?.addFiles?.(dropped);
  });
  function syncBookNotesBtn() {
    const savedNote = bookKey ? readBookNote(bookKey) : '';
    bookNotesBtn.classList.toggle('has-note', Boolean(savedNote));
    bookNotesBtn.title = savedNote ? 'Edit your saved notes for this audiobook' : 'Add notes for this audiobook';
  }
  listen(bookNotesBtn, 'click', () => {
    if (!bookKey) return;
    const item = deps.getCurrentItem();
    openBookNotes({
      doc,
      bookKey,
      bookTitle: item?.title || 'Audiobook',
      opener: bookNotesBtn,
    });
  });
  stops.push(onBookNotesChange((key) => {
    if (bookKey && (!key || key === bookKey)) syncBookNotesBtn();
  }));
  stops.push(deps.onBookBookmarksChange(key => {
    if (bookKey && (!key || key === bookKey)) renderBookmarks();
  }));
  function stopResumeUpdates() {
    doc.removeEventListener?.('timeupdate', syncResume, { capture: true });
    doc.removeEventListener?.('seeked', syncResume, { capture: true });
  }
  stops.push(() => {
    bookExtrasAbort?.abort();
    bookExtrasAbort = null;
    closeBookNotes();
    stopResumeUpdates();
    clearBookmarkStatus();
    bookmarkList.replaceChildren();
  });

  /* -- Full-width waveform -- */
  let wideWaveform = null;
  let wideMediaWatching = false;
  let wfDurationSec = 0;
  let wfItemKey = '';
  let wfPointerId = null;
  let wfScrubbing = false;
  let partText = '';

  // HTML playback seeks on press and previews moves. MPV previews the whole
  // gesture and sends its only seek on release.
  let wfDrag = null;

  function startWideDrag(target, id) {
    const release = (event) => finishWideSeek(event);
    const win = doc?.defaultView ?? globalThis.window;
    const capture = { capture: true };
    doc?.addEventListener?.('pointerup', release, capture);
    doc?.addEventListener?.('pointercancel', release, capture);
    win?.addEventListener?.('blur', release);
    wfDrag = {
      itemKey: wfItemKey, target, committed: target, mpv: isMpvPlaybackActive(), id,
      unlisten: () => {
        doc?.removeEventListener?.('pointerup', release, capture);
        doc?.removeEventListener?.('pointercancel', release, capture);
        win?.removeEventListener?.('blur', release);
      },
    };
    if (!wfDrag.mpv) deps.beginSeekScrub?.();
  }

  function endWideDrag(commit) {
    const drag = wfDrag;
    if (!drag) return;
    wfDrag = null;
    drag.unlisten();
    const canCommit = Boolean(commit && drag.target != null && drag.itemKey === wfItemKey && wideVisible && !wfSeek.disabled);
    if (drag.mpv) {
      endMpvScrub(!canCommit, drag);
      return;
    }
    if (canCommit && drag.target !== drag.committed) {
      deps.seekToPosition(drag.target);
    }
    deps.endSeekScrub?.(canCommit ? { commit: true, target: drag.target } : { commit: false });
  }

  function resetWideScrub(commit = false) {
    const id = wfPointerId;
    wfPointerId = null;
    wideWaveform?.endPointer?.();
    wfScrubbing = false;
    endWideDrag(commit);
    try {
      if (id !== null && wfSeek.hasPointerCapture?.(id)) wfSeek.releasePointerCapture?.(id);
    } catch (_) {}
  }

  function setAppWideWaveform(visible) {
    const app = doc?.getElementById?.('app');
    if (!app?.dataset) return;
    if (visible) {
      if (app.dataset.wideWaveform !== 'true') app.dataset.wideWaveform = 'true';
    } else if ('wideWaveform' in app.dataset) {
      delete app.dataset.wideWaveform;
    }
  }

  const WIDE_MEDIA_EVENTS = ['timeupdate', 'seeked', 'durationchange', 'loadedmetadata'];
  function onWideMediaEvent() {
    if (!destroyed) syncWideWaveform();
  }
  function setWideMediaWatch(on) {
    const next = Boolean(on);
    if (next === wideMediaWatching) return;
    wideMediaWatching = next;
    for (const type of WIDE_MEDIA_EVENTS) {
      if (next) doc?.addEventListener?.(type, onWideMediaEvent, { capture: true });
      else doc?.removeEventListener?.(type, onWideMediaEvent, { capture: true });
    }
  }

  function syncWideBookmarks() {
    if (!wideWaveform) return;
    const marks = bookKey ? deps.listBookBookmarks(bookKey).filter((mark) => mark.fileId === bookmarkFile) : [];
    wideWaveform.setBookmarks(marks);
  }

  const SEEKABLE_WIDE_TYPES = new Set(['audio', 'video', 'podcast', 'audiobook']);

  function syncChapterPart() {
    const chapters = current?._extra?.computer?.chapters;
    const live = chapters?.length ? deps.getPlaybackPosition?.() : null;
    let chapter = '';
    if (live?.itemId === current?.id && chapters?.length) {
      const position = wfScrubbing ? Number(wfSeek.value) : getMpvScrubPosition() ?? live.position;
      chapter = chapterSubtitle(chapters, chapterIndexAt(chapters, position));
    }
    const subtitle = [partText, chapter].filter(Boolean).join(' \u00b7 ');
    setText(part, subtitle);
    part.hidden = !subtitle;
  }

  function readSeekableInfo(item) {
    if (!item || isWebBookmarkItem(item) || item.delivery === 'browser') return null;
    const finiteKnown = isComputerItem(item) || item.delivery === 'on-demand';
    const live = deps.getPlaybackPosition?.();
    const matched = live && live.itemId === item.id ? live : null;
    if (!isComputerItem(item)) {
      if (item.delivery === 'live' || (!finiteKnown && (item.type === 'radio' || item.type === 'tv'))) return null;
      const barSeek = doc?.getElementById?.('player-seek');
      if ((!finiteKnown || matched) && barSeek?.classList?.contains?.('is-live')) return null;
    }
    const part = !isComputerItem(item) ? deps.getCurrentPart?.(item.id) : null;
    const partDur = Number(part?.parts?.[part.index]?.duration);
    const reported = isComputerItem(item)
      ? Number(item._extra?.computer?.duration)
      : (Number.isFinite(partDur) && partDur > 0 ? partDur : Number(item.duration));
    const liveDur = matched ? Number(matched.duration) : 0;
    const mpv = isComputerItem(item) && isMpvPlaybackActive();
    const total = Number.isFinite(liveDur) && liveDur > 0
      ? liveDur
      : (!mpv && Number.isFinite(reported) && reported > 0 ? reported : 0);
    if (!(total > 0) && !finiteKnown && !SEEKABLE_WIDE_TYPES.has(item.type)) return null;
    const position = matched && Number.isFinite(matched.position) && matched.position >= 0
      ? (total > 0 ? Math.min(total, matched.position) : 0)
      : 0;
    const seekable = matched?.seekable !== false && (!mpv || getMpvSnapshot()?.seekable !== false);
    return { position, duration: total, partIndex: part?.index ?? '', mpv, seekable };
  }

  function ensureWideWaveform() {
    if (wideWaveform) return wideWaveform;
    wideWaveform = deps.createWaveform({
      canvas: wfCanvas,
      seek: wfSeek,
      hoverCard: wfHoverCard,
      wide: true,
      doc,
      win: deps.win,
    });
    return wideWaveform;
  }

  function syncWideWaveform() {
    if (destroyed) return;
    const enabled = deps.getSettings?.()?.nowPlayingWideWaveform === true;
    const item = current;
    setWideMediaWatch(enabled || Boolean(item?._extra?.computer?.chapters?.length));
    const info = enabled ? readSeekableInfo(item) : null;
    const visible = Boolean(enabled && info);
    wideVisible = visible;
    wideWaveformBar.hidden = !visible;
    setAppWideWaveform(visible);
    if (!visible) {
      wfItemKey = '';
      resetWideScrub();
      wfDurationSec = 0;
      wfSeek.disabled = true;
      wfSeek.value = '0';
      setText(wfCurrent, '--:--');
      updateDuration(wfDuration, 0);
      if (wideWaveform) {
        wideWaveform.setItem(null);
        wideWaveform.setBookmarks([]);
        wideWaveform.setState({ enabled: false });
        if (!enabled) {
          wideWaveform.destroy();
          wideWaveform = null;
        }
      }
      syncChapterPart();
      return;
    }
    const nextItemKey = `${item.id}|${info.partIndex}`;
    if (nextItemKey !== wfItemKey) {
      wfItemKey = nextItemKey;
      resetWideScrub();
      wfSeek.value = '0';
    }
    const wf = ensureWideWaveform();
    const hasDuration = info.duration > 0;
    const canSeek = hasDuration && info.seekable;
    if (!canSeek || (wfDrag?.mpv && !info.mpv)) resetWideScrub();
    wfDurationSec = info.duration;
    wfSeek.disabled = !canSeek;
    wfSeek.min = '0';
    wfSeek.max = hasDuration ? String(info.duration) : '0';
    wfSeek.step = 'any';
    const position = info.mpv ? getMpvScrubPosition() ?? info.position : info.position;
    const pos = hasDuration ? (wfScrubbing ? Number(wfSeek.value) : position) : 0;
    if (!wfScrubbing || !hasDuration) wfSeek.value = String(pos);
    setText(wfCurrent, fmtTime(pos));
    updateDuration(wfDuration, info.duration, pos);
    wf.setItem(item);
    syncWideBookmarks();
    wf.setState({ enabled: canSeek, position: pos, total: info.duration });
    syncChapterPart();
  }

  function seekWidePointer(e, force = false) {
    if (!wideVisible || wfSeek.disabled) return false;
    if (!force && !wfDrag) return false;
    const total = wfDurationSec;
    const target = wideWaveform?.pointerTarget?.(e, total, force);
    if (target == null) return false;
    wfScrubbing = true;
    wfSeek.value = String(target);
    setText(wfCurrent, fmtTime(target));
    updateDuration(wfDuration, total, target);
    wideWaveform?.setState({ enabled: true, position: target, total });
    if (force) startWideDrag(target, e.pointerId);
    wfDrag.target = target;
    if (wfDrag.mpv) noteMpvScrub(target, wfDrag);
    else {
      if (force) deps.seekToPosition(target);
      syncChapterPart();
    }
    return Boolean(wfDrag);
  }

  listen(wfSeek, 'keydown', (event) => {
    if (wfSeek.disabled) return;
    const live = deps.getPlaybackPosition?.();
    const pos = live && live.itemId === current?.id && Number.isFinite(live.position) ? live.position : undefined;
    seekArrowKey(event, pos);
  });
  listen(wfSeek, 'pointerdown', (e) => {
    if (e.button !== 0 || e.isPrimary === false || wfSeek.disabled) return;
    if (wfDrag || isMpvScrubbing()) {
      e.preventDefault?.();
      return;
    }
    if (!wfSeek.classList.contains('is-waveform') || !seekWidePointer(e, true)) {
      if (isMpvPlaybackActive()) startWideDrag(null, e.pointerId);
      return;
    }
    e.preventDefault?.();
    wfSeek.focus?.({ preventScroll: true });
    if (e.pointerId != null) {
      wfPointerId = e.pointerId;
      try { wfSeek.setPointerCapture?.(e.pointerId); } catch (_) {}
    }
  });
  listen(wfSeek, 'pointermove', (e) => {
    if (wfPointerId === null || e.pointerId !== wfPointerId) return;
    if (wfSeek.disabled || !wfSeek.classList.contains('is-waveform')) return;
    seekWidePointer(e);
  });
  const suppressWideTouch = (e) => {
    if (!wfSeek.disabled && wfSeek.classList.contains('is-waveform')) e.preventDefault?.();
  };
  listen(wfSeek, 'touchstart', suppressWideTouch, { passive: false });
  listen(wfSeek, 'touchmove', suppressWideTouch, { passive: false });
  listen(wfSeek, 'input', (e) => {
    if (wfPointerId !== null || wfSeek.disabled) return;
    const total = wfDurationSec > 0 ? wfDurationSec : Number(wfSeek.max);
    if (!(total > 0)) return;
    if (!wfDrag && isMpvScrubbing()) return;
    wfScrubbing = true;
    const limit = wfDrag?.id != null ? interactiveSeekLimit(total) : total;
    const target = Math.max(0, Math.min(limit, Number(e.target.value) || 0));
    if (Number(wfSeek.value) !== target) wfSeek.value = String(target);
    setText(wfCurrent, fmtTime(target));
    updateDuration(wfDuration, total, target);
    wideWaveform?.setState({ enabled: true, position: target, total });
    if (isMpvPlaybackActive()) {
      if (!wfDrag) startWideDrag(null);
      wfDrag.target = target;
      noteMpvScrub(target, wfDrag);
    } else {
      deps.seekToPosition(target);
      syncChapterPart();
    }
  });
  const finishWideSeek = (e) => {
    const id = wfPointerId ?? wfDrag?.id;
    if (id != null && e?.pointerId != null && e.pointerId !== id) return;
    if (id != null && e?.type === 'change') return;
    if (!wfScrubbing && !wfDrag) return;
    if (wfPointerId !== null && e?.type === 'pointerup' && Number.isFinite(e.clientX)) seekWidePointer(e);
    const cancelled = e?.type === 'pointercancel' || e?.type === 'lostpointercapture' || e?.type === 'blur';
    resetWideScrub(!cancelled);
    syncWideWaveform();
  };
  listen(wfSeek, 'change', finishWideSeek);
  listen(wfSeek, 'pointerup', finishWideSeek);
  listen(wfSeek, 'pointercancel', finishWideSeek);
  listen(wfSeek, 'lostpointercapture', finishWideSeek);
  listen(wfSeek, 'blur', finishWideSeek);
  stops.push(() => {
    resetWideScrub();
    setWideMediaWatch(false);
    setAppWideWaveform(false);
    wideWaveform?.destroy?.();
    wideWaveform = null;
  });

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
      if (!destroyed && current === item && doc.activeElement === active) focus();
    });
  }

  function render() {
    if (destroyed) return;
    const item = activeItem();
    const v = view();
    current = item || null;
    partText = v.part || '';
    syncBook(item);
    syncShuffleBadge();
    const focusWasInEmpty = !v.empty && !empty.hidden && empty.contains?.(doc.activeElement);
    root.dataset.state = v.empty ? 'empty' : 'playing';
    empty.hidden = !v.empty;
    layout.hidden = v.empty;
    syncRecent();
    syncMeter();
    if (v.empty) {
      if (copyItem || copyTitle) resetCopy();
      copyItem = copyTitle = null;
      root.classList.remove('is-mpv-video');
      syncPicture(null);
      syncBest(null);
      syncWiki(null);
      renderFacts([]);
      clearTick();
      syncBackdropLayers();
      syncWideWaveform();
      if (npOptions.isOpen) npOptions.sync();
      return;
    }
    setText(kind, v.kind);
    kind.hidden = !v.kind;
    setText(title, v.name);
    setText(category, v.category ? `Category: ${v.category}` : '');
    category.hidden = !v.category;
    renderFavorite(v.favorite, v.category);
    if (focusWasInEmpty) focusPlaybackControl(item);
    syncArtLocate();
    setText(artInitials, v.initials);
    artInitials.hidden = !v.initials;
    art.style?.setProperty?.('--ph-hue', String(v.hue));
    root.style?.setProperty?.('--np-tint-hue', String(v.hue));
    art.classList.toggle('is-book-cover', Boolean(v.bookCover));
    art.classList.toggle('is-video-poster', Boolean(v.videoPoster));
    root.classList.toggle('is-mpv-video', Boolean(v.videoPoster) && isMpvPlaybackActive());
    renderSong(v.song);
    setText(detailsHeading, isComputerItem(item) ? 'File details' : isWebBookmarkItem(item) ? 'Web details' : NOW_PLAYING_TEXT.detailsHeading);
    renderFacts(v.rows);
    syncPicture(item);
    art.classList.toggle('is-logo', v.logo && !picture.showingSong);
    syncBackdropLayers();
    syncBest(item);
    syncWiki(item);
    syncTick();
    syncWideWaveform();
    if (npOptions.isOpen) npOptions.sync();
  }

  /* -- Controls -- */
  listen(libraryBtn, 'click', () => deps.openMode('library'));
  listen(tunerBtn, 'click', () => {
    if (!tunerBtn.hidden) deps.openMode('tuner');
  });
  listen(listBtn, 'click', () => {
    const item = activeItem();
    if (!item) return;
    toggleCategoryMenu(listBtn, null, item, {
      ensureFavorite: () => {
        if (!deps.isFavorite(item.id)) deps.addFavorite(item);
      },
    });
  });
  listen(fav, 'click', () => {
    const item = activeItem();
    if (!item) return;
    if (deps.isFavorite(item.id)) deps.removeFavorite(item.id);
    else deps.addFavorite(item);
    render();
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
      if (!destroyed && request === copyRequest) setText(copyStatus, COPY_FAILED);
      return;
    }
    if (destroyed || request !== copyRequest) return;
    setText(copyBtn, COPIED_SONG_LABEL);
    setText(copyStatus, COPIED_SONG_LABEL);
    if (copyTimer !== null) deps.clearTimer(copyTimer);
    copyTimer = deps.setTimer(() => {
      copyTimer = null;
      if (destroyed) return;
      setText(copyBtn, COPY_SONG_LABEL);
      if (copyStatus.textContent === COPIED_SONG_LABEL) setText(copyStatus, '');
    }, COPIED_MS);
  });

  // The star for the song: the player bar's own rules (song-star.js), so it
  // shows only when what is announced looks like a song.
  const songStar = deps.bindSongStar({
    button: songStarBtn,
    songLabels: true,
    starred: deps.starred,
    getNowPlaying: deps.getNowPlaying,
    getCurrentItem: shownCurrent,
    subscribe: deps.subscribe,
  });
  stops.push(() => songStar?.destroy?.());

  // The large sound meter: the player bar's meter with bigger LEDs, on the
  // same shared signal. Muted playback shows a steady row while the signal
  // rests. The signal runs only while audible playback is visible.
  const meter = deps.createMeter({
    root: meterBox,
    canvas,
    signal: deps.signal,
    win: deps.win,
    doc,
    segments: NOW_PLAYING_METER_SEGMENTS,
    ...meterAppearanceFromSettings(deps.getSettings?.()),
  });
  stops.push(() => meter?.destroy?.());

  // The meter and its controls follow the saved look (style, colors, bands,
  // peak hold), whoever changed it: these controls, the player bar's meter
  // (a click cycles the style) or a restored profile.
  function setPressed(chip, on) {
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    chip.classList.toggle('is-active', on);
  }
  function syncMeterLook() {
    const look = meterAppearanceFromSettings(deps.getSettings?.());
    meter?.setAppearance?.(look);
    if (meterStyleSelect.value !== look.style) meterStyleSelect.value = look.style;
    for (const [id, chip] of meterPalettes.chips) setPressed(chip, id === look.palette);
    for (const [count, chip] of meterBands.chips) setPressed(chip, count === look.bars);
    for (const [hold, chip] of meterHolds.chips) setPressed(chip, hold === look.peakHold);
  }
  function saveMeterLook(partial) {
    deps.saveSettings(partial);
    syncMeterLook();
  }
  function setMeterPanelOpen(open) {
    meterPanel.inert = !open;
    meterPanel.hidden = !open;
    meterToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    meterToggle.classList.toggle('is-open', open);
  }
  listen(meterToggle, 'click', () => setMeterPanelOpen(meterPanel.hidden));
  // Escape closes the panel and puts focus back on its button.
  listen(meterBox, 'keydown', (event) => {
    if (event.key !== 'Escape' || meterPanel.hidden) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    setMeterPanelOpen(false);
    meterToggle.focus?.();
  });
  listen(meterStyleSelect, 'change', () => saveMeterLook({ meterStyle: meterStyleId(meterStyleSelect.value) }));
  for (const [id, chip] of meterPalettes.chips) listen(chip, 'click', () => saveMeterLook({ meterPalette: id }));
  for (const [count, chip] of meterBands.chips) listen(chip, 'click', () => saveMeterLook({ meterBands: count }));
  for (const [hold, chip] of meterHolds.chips) listen(chip, 'click', () => saveMeterLook({ meterPeakHold: hold }));
  listen(meterReset, 'click', () => saveMeterLook({
    meterStyle: DEFAULT_METER_APPEARANCE.style,
    meterPalette: DEFAULT_METER_APPEARANCE.palette,
    meterBands: DEFAULT_METER_APPEARANCE.bars,
    meterPeakHold: DEFAULT_METER_APPEARANCE.peakHold,
  }));

  /* -- Events -- */
  const on = (event, fn) => {
    const stop = deps.subscribe(event, fn);
    if (typeof stop === 'function') stops.push(stop);
  };
  function refreshStation() {
    loadPlaylistBadgeNames(deps.getFavorites(), activeItem());
    render();
  }
  function syncShuffleBadge() {
    const show = isComputerItem(current) && current._extra?.computer?.kind !== 'Audiobook' && isComputerShuffle();
    shuffleBadge.hidden = !show;
    if (!show) return;
    const scope = describeComputerShuffleScope();
    const label = scope.label ? `Shuffling \u00b7 ${scope.label}` : 'Shuffling';
    setText(shuffleBadge, label);
    shuffleBadge.title = scope.label ? `Shuffle on: ${scope.label}` : 'Shuffle on';
  }
  stops.push(onComputerShuffleChange(syncShuffleBadge));
  on('current-item', refreshStation);
  stops.push(subscribeMpvPlayback(() => { if (!destroyed) render(); }));
  stops.push(appSubscribe(MPV_SCRUB_CHANGE, syncWideWaveform));
  on('playing-change', () => {
    if (!artPlaybackActive()) artFx?.resetAudio();
    render();
  });
  on(PLAYER_SILENT_CHANGE, () => {
    if (artPlaybackSilent()) artFx?.resetAudio();
    syncMeter();
  });
  on('loudness-change', (enabled) => {
    loudnessEventState = typeof enabled === 'boolean' ? enabled : null;
    syncMeter();
  });
  on(COMPUTER_CONVERTED_CHANGE, render);
  on(COMPUTER_LEVELLING_CHANGE, () => renderFacts(view().rows || []));
  // The clock starts and stops with this (play-clock.js), and the timer too.
  on(MEDIA_ADVANCING_EVENT, render);
  on(NOW_PLAYING_EVENT, render);
  on('playlists-change', () => {
    syncArtLocate();
    if (current?.source === 'playlist') renderFacts(view().rows);
  });
  on('favorites-change', refreshStation);
  on(FAVORITE_GROUPS_EVENT, render);
  // The stream that plays is known once the relay has connected.
  on('media-relay', render);
  stops.push(onPlayedStreamChange((id) => {
    if (current && (!id || id === current.id)) renderFacts(view().rows || []);
  }));
  function syncTabLinks() {
    tunerBtn.hidden = !isTabShown('tuner', deps.getSettings());
  }
  on(BROWSER_BAR_CHANGE, () => render());
  stops.push(onRecentPlaysChange(syncRecent));
  on(COMPUTER_LOCK_EVENT, syncRecent);
  on('settings-change', () => {
    syncRecent();
    syncPicture(activeItem());
    syncArtLocate();
    syncBackdrop();
    void syncArtFx();
    loudnessEventState = null;
    syncSurprise();
    syncTabLinks();
    syncMeterLook();
    syncMeter();
    syncBest(current);
    syncWiki(current);
    wideWaveform?.refreshTheme?.();
    syncWideWaveform();
    if (isComputerItem(current)) renderFacts(view().rows);
  });
  const stopPictures = deps.onStationImagesChange?.(() => {
    if (destroyed) return;
    syncPicture(activeItem());
    if (!empty.hidden) syncRecent();
  });
  if (typeof stopPictures === 'function') stops.push(stopPictures);
  if (typeof deps.subscribeBrowserState === 'function') {
    const stopBrowser = deps.subscribeBrowserState((next, prev) => {
      if (destroyed) return;
      if (
        next.playing_audio !== prev?.playing_audio
        || next.muted !== prev?.muted
        || next.url !== prev?.url
        || next.title !== prev?.title
        || next.media_title !== prev?.media_title
        || next.artist !== prev?.artist
        || next.artwork !== prev?.artwork
        || next.favicon !== prev?.favicon
        || next.eq_status !== prev?.eq_status
        || next.eq_reason !== prev?.eq_reason
      ) {
        render();
      }
    });
    if (typeof stopBrowser === 'function') stops.push(stopBrowser);
  }
  if (doc?.addEventListener) {
    const onVisibility = () => { if (!destroyed) render(); };
    doc.addEventListener('visibilitychange', onVisibility);
    stops.push(() => doc.removeEventListener('visibilitychange', onVisibility));
  }

  syncSurprise();
  syncTabLinks();
  syncBackdrop();
  syncMeterLook();
  refreshStation();
  if (deps.getBrowserState?.()?.ready === true && typeof deps.fetchBrowserState === 'function') {
    void deps.fetchBrowserState().catch(() => {});
  }

  // The Visualizer behind the tab: its own controller (the Tuner's, made
  // general) adds a dimmed layer under the scrim while it is wanted, follows
  // the strength through the layer's opacity only, and hands the live
  // Visualizer on when the tab is left for the Visualizer or for a Tuner
  // that shows it too. Nothing of the Visualizer loads until it is wanted.
  const detachBackdrop = deps.attachBackdrop?.(root, {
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
  // The system's reduced-motion choice can change while the tab is open.
  let motionQuery = null;
  try { motionQuery = deps.win?.matchMedia?.('(prefers-reduced-motion: reduce)') || null; } catch (_) { motionQuery = null; }
  if (typeof motionQuery?.addEventListener === 'function') {
    const onMotion = () => {
      if (destroyed) return;
      if (stopWikiLeaving && reducedMotion()) hideWiki(false);
      if (reducedMotion()) clearSideFade();
      void syncArtFx();
      detachBackdrop?.refresh?.();
      npOptions.sync();
    };
    motionQuery.addEventListener('change', onMotion);
    stops.push(() => motionQuery.removeEventListener('change', onMotion));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    closeCategoryMenu({ restoreFocus: false });
    clearTick();
    clearArtFade();
    clearSideSongArt();
    if (copyTimer !== null) deps.clearTimer(copyTimer);
    copyTimer = null;
    picture.songAbort?.abort();
    picture.abort?.abort();
    computerPicture.show('', '');
    picture = { key: '', abort: null };
    closeWikiMenu();
    closeWikiEditor();
    clearWiki();
    best?.destroy?.();
    best = null;
    for (const stop of stops.splice(0).reverse()) {
      try { stop(); } catch (_) { /* the rest still runs */ }
    }
    root.remove?.();
  }

  return {
    root,
    refresh: render,
    destroy,
    meter,
    parts: {
      empty, layout, surpriseToggle, surpriseArea, infoHead, title, kind, shuffleBadge, category, fav, song, songText, songStarBtn, copyBtn, copyStatus,
      songArtBox, songArtImg, songArtFade,
      announcer, part, detailsHeading, facts, convertedCopy, convertFrom, convertArrows, convertTo, bestHost, wiki, wikiHeading, wikiBody, wikiCredit,
      wikiMenuBtn, wikiMenu, wikiChangeItem, wikiResetItem, wikiEditor, wikiEditorLabel, wikiInput, wikiEditorStatus, wikiSave, wikiCancel, art, artLocate, artImg, artFade, artInitials, artPrev, artNext, artCounter, backdrop, backdropImg, meterBox, loudnessTopBar, canvas, loudnessBottomBar, mutedLabel, loudnessLabel, libraryBtn, tunerBtn,
      meterToggle, meterPanel, meterStyleSelect, meterReset,
      tint, scrim, scroller, surpriseBar, details,
      wideWaveformBar, wfCurrent, wfWrap, wfCanvas, wfSeek, wfHoverCard, wfDuration,
      optionsBtn: npOptions.button, optionsPanel: npOptions.panel, options: npOptions.parts,
      meterPaletteChips: meterPalettes.chips, meterBandChips: meterBands.chips, meterPeakChips: meterHolds.chips,
    },
    optionsPopover: npOptions,
    get timerPending() { return tick !== null || copyTimer !== null || bookmarkTimer !== null; },
    get pictureLoading() { return Boolean(picture.abort); },
    get destroyed() { return destroyed; },
  };
}

/* ---------------- Mode registration ---------------- */

let session = null;
const subs = [];

function tearDown() {
  while (subs.length) { try { subs.pop()(); } catch (_) {} }
  if (session) {
    const current = session;
    session = null;
    try { current.destroy(); } catch (error) { console.error('Now Playing teardown failed:', error); }
  }
}

export function renderNowPlaying(host, options = {}) {
  tearDown();
  session = mountNowPlaying(host, options);
  const on = options.subscribe || appSubscribe;
  subs.push(on('mode-change', (mode) => {
    if (mode !== NOW_PLAYING_MODE) tearDown();
  }));
}

/** For tests: whether the tab is mounted right now. */
export function nowPlayingMounted() { return Boolean(session); }
