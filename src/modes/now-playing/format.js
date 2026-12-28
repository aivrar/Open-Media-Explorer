import { durationTooltip, entryDurationText } from '../../lib/computer-catalog.js';
import { isComputerItem } from '../../lib/item-model.js';
import { partLabel } from '../../lib/media-parts.js';
import { stationSongBlock } from '../../lib/starred-songs.js';
import { withFavoriteName } from '../../lib/favorite-names.js';
import { playlistBadgeName } from '../../lib/playlists.js';
import { getSourceLabel } from '../../lib/sources.js';
import { cleanBitrate, cleanCodec, formatStreamQuality } from '../../lib/stream-quality.js';
import { playedStreamOf, stationStreamLabel } from '../../lib/played-streams.js';
import { artworkInitials, initialsHue } from '../../lib/initials.js';
import { isWebBookmarkItem, makeLiveBrowserItem, webItemUrl } from '../../lib/browser-client.js';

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

/** Labels of the arrows that page through a file's embedded pictures. */
export const NOW_PLAYING_ART_TEXT = Object.freeze({
  previous: 'Previous embedded image',
  next: 'Next embedded image',
  counter: (index, count) => `${index + 1} / ${count}`,
});

/* ---------------- Pure parts: what is shown ---------------- */

function browserHostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (_) { return ''; }
}

export function browserNowPlayingItem(bState, browserLeading = false) {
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

export function songCoverApplies(item) {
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
