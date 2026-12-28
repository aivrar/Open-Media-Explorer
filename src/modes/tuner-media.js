import {
  albumsOf, audiobooksOf, booksOf, computerItemId, episodeCode, episodeTitle, fileName,
  isAudiobook, isAudioSnippet, moviesOf, musicOf, showsOf, sortBy, totalLengthText, videosOf, videoTitle,
} from '../lib/computer-catalog.js';
import { bookPlaybackOptions, bookResumeIndex } from '../lib/computer-play.js';
import { isTabShown } from '../lib/top-tabs.js';
import { hasLocalMediaTab } from '../lib/layout-config.js';

export const ownBands = [
  { id: 'music', label: 'Music' }, { id: 'videos', label: 'Videos' }, { id: 'audiobooks', label: 'Audiobooks' },
];
export const WEB_BAND = 'web';
export const FAVORITES_BAND = 'favorites';
export const isOwnBand = (band) => ownBands.some(({ id }) => id === band);
export const isWebBand = (band) => band === WEB_BAND;
export const isFavoritesBand = (band) => band === FAVORITES_BAND;

/** The band buttons after Favorites, in the order they sit on the bar. A mix
 *  of bands always lists its bands in this order. */
export const BAND_ORDER = Object.freeze(['radio', 'tv', 'music', 'videos', 'audiobooks', WEB_BAND]);
export const LIVE_BANDS = Object.freeze(['radio', 'tv']);
export const BAND_LABELS = Object.freeze({
  [FAVORITES_BAND]: '\u2605 Favorites', radio: 'Radio', tv: 'TV', music: 'Music', videos: 'Videos',
  audiobooks: 'Audiobooks', [WEB_BAND]: 'Web',
});
export const isLiveBand = (band) => LIVE_BANDS.includes(band);

const sameBands = (a, b) => a.length === b.length && a.every((band, index) => band === b[index]);

/**
 * The bands to keep selected: only those on the bar right now (`visible`),
 * each once, in the order of the bar. Favorites stands alone (it is never part
 * of a mix). Nothing left means Radio.
 */
export function normalizeSelectedBands(bands, visible = [FAVORITES_BAND, ...BAND_ORDER]) {
  const shown = Array.isArray(visible) ? visible : [];
  const chosen = new Set(Array.isArray(bands) ? bands : []);
  if (chosen.has(FAVORITES_BAND) && shown.includes(FAVORITES_BAND)) return [FAVORITES_BAND];
  const kept = BAND_ORDER.filter((band) => chosen.has(band) && shown.includes(band));
  return kept.length ? kept : ['radio'];
}

/**
 * What a click on a band button does to the bands on the dial (a pure
 * decision; the caller applies it). `currentBands` is what is selected now,
 * `visible` the bands on the bar.
 *  - Favorites always stands alone: it replaces any mix.
 *  - On Favorites, any other band replaces Favorites.
 *  - A band not selected yet joins the mix; one already in a mix leaves it
 *    (a click can never empty the dial: the last band stays and is simply
 *    asked again).
 *  - A band that is not on the bar changes nothing.
 */
export function toggleSelectedBands(currentBands, clickedBand, visible = [FAVORITES_BAND, ...BAND_ORDER]) {
  const shown = Array.isArray(visible) ? visible : [];
  const onFavorites = Array.isArray(currentBands) && currentBands.includes(FAVORITES_BAND);
  if (clickedBand === FAVORITES_BAND) return shown.includes(FAVORITES_BAND) ? [FAVORITES_BAND] : normalizeSelectedBands(currentBands, shown);
  const current = normalizeSelectedBands(currentBands, shown);
  if (!BAND_ORDER.includes(clickedBand) || !shown.includes(clickedBand)) return current;
  if (onFavorites) return [clickedBand];
  if (!current.includes(clickedBand)) return BAND_ORDER.filter((band) => band === clickedBand || current.includes(band));
  return current.length > 1 ? current.filter((band) => band !== clickedBand) : [clickedBand];
}

/** True when `a` and `b` select the same bands. */
export const sameSelectedBands = (a, b) => sameBands(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []);

/**
 * One dial list out of several: stops are taken in turn from each non-empty
 * list (the first of each, then the second of each, ...), so a long list
 * cannot bury a short one. A stop whose id is already on the dial is skipped
 * (the next one of that list takes its turn).
 */
export function interleaveBandLists(lists) {
  const queues = (Array.isArray(lists) ? lists : []).filter((list) => Array.isArray(list) && list.length > 0);
  const positions = queues.map(() => 0);
  const seen = new Set();
  const merged = [];
  let live = queues.length;
  while (live > 0) {
    live = 0;
    for (let q = 0; q < queues.length; q += 1) {
      const list = queues[q];
      let at = positions[q];
      while (at < list.length) {
        const stop = list[at];
        at += 1;
        if (!stop) continue;
        if (stop.id != null) {
          if (seen.has(stop.id)) continue;
          seen.add(stop.id);
        }
        merged.push(stop);
        break;
      }
      positions[q] = at;
      if (at < list.length) live += 1;
    }
  }
  return merged;
}

/** "Radio + Music + Web": the bands of a mix as the buttons name them. */
export function mixedBandsLabel(bands) {
  return (Array.isArray(bands) ? bands : []).map((band) => BAND_LABELS[band] || band).join(' + ');
}

/**
 * The line under the list for a mix: "142 stops across Radio + Music + Web",
 * "9 favorites across Radio + Music" for the favorites source, or
 * "4 favorites in Rock" for one category; `loadingMore` adds the sign that
 * live stations are still arriving.
 */
export function mixedStopsCaption({ count, bands, favorites = false, groupName = '', loadingMore = false }) {
  const n = Math.max(0, Number(count) || 0);
  const label = mixedBandsLabel(bands);
  const base = groupName
    ? `${n} favorite${n === 1 ? '' : 's'} in ${groupName}`
    : favorites
      ? `${n} favorite${n === 1 ? '' : 's'} across ${label}`
      : `${n} stop${n === 1 ? '' : 's'} across ${label}`;
  return base + (loadingMore ? ' \u00b7 loading more\u2026' : '');
}

/** The band a Computer stop belongs to ('music', 'videos' or 'audiobooks'). */
export function ownStopBand(station) {
  if (station?.type === 'video') return 'videos';
  return station?.book ? 'audiobooks' : 'music';
}

const OWN_STOP_TAGS = Object.freeze({ music: 'Music', videos: 'Video', audiobooks: 'Audiobook' });

/** The kind shown first on a Computer stop's card inside a mix. */
export function ownStopTag(station) {
  return OWN_STOP_TAGS[ownStopBand(station)];
}

const libraries = new WeakMap();
function libraryIndex(items) {
  let index = libraries.get(items);
  if (!index) {
    const available = new Set();
    for (const entry of items) {
      if (entry.kind === 'video') available.add('videos');
      else if (entry.kind === 'audio' && !isAudioSnippet(entry)) available.add(isAudiobook(entry) ? 'audiobooks' : 'music');
      if (available.size === ownBands.length) break;
    }
    index = { available, bands: new Map() };
    libraries.set(items, index);
  }
  return index;
}

export function visibleBands(items, settings, { hasWeb = false, hasFavorites = false } = {}) {
  const bands = hasFavorites ? [FAVORITES_BAND, 'radio', 'tv'] : ['radio', 'tv'];
  for (const { id } of ownBands) {
    if (hasLocalMediaTab(settings, id) && libraryIndex(items).available.has(id)) bands.push(id);
  }
  if (hasWeb && isTabShown('browser', settings)) bands.push(WEB_BAND);
  return bands;
}

function stop(id, title, entries, detail = '', artId, book, artVer = '') {
  const video = entries[0].kind === 'video';
  const resolvedVer = artVer
    || (artId && entries.find((entry) => entry.id === artId)?.art_ver)
    || entries[0]?.art_ver
    || '';
  return {
    id, title, source: 'computer', type: video ? 'video' : 'audio', entries, detail, book,
    _extra: { computer: {
      // Readable videos can supply a frame when the index has no cover information.
      id: artId || entries[0].id,
      hasCover: Boolean(artId),
      ...(resolvedVer && { artVer: resolvedVer }),
      noPicture: video && !artId && entries[0].has_cover === false,
      unreadable: video && Boolean(entries[0].error),
    } },
  };
}

function single(entry, title = entry.title || fileName(entry), detail = entry.artist) {
  return stop(computerItemId(entry), title, [entry], detail, (entry.art || entry.has_cover) && entry.id);
}

function videoStopDetail(entry) {
  return [entry.year, totalLengthText(entry)].filter(Boolean).join(' · ') || entry.rel?.split('/').at(-2) || '';
}

function indexStops(stations) {
  const positions = new Map();
  stations.forEach((station, index) => {
    for (const entry of station.entries) positions.set(computerItemId(entry), index);
  });
  return { stations, positions };
}

// The library reuses its items array until a file changes. Build only the band being opened.
export function computerStops(items, band, { musicView = 'albums', titleSource } = {}) {
  const { bands } = libraryIndex(items);
  const key = band === 'music' && musicView === 'songs'
    ? 'music:songs'
    : band === 'videos' ? `videos:${titleSource || 'metadata'}` : band;
  if (bands.has(key)) return bands.get(key);
  let stations;
  if (band === 'music' && musicView === 'songs') {
    const music = musicOf(items);
    const albumArt = new Map();
    for (const album of albumsOf(music)) {
      if (!album.artEntryId) continue;
      const rep = album.tracks.find((track) => track.id === album.artEntryId) || album.tracks[0];
      for (const track of album.tracks) albumArt.set(track.id, rep);
    }
    stations = sortBy(music, (entry) => entry.title || fileName(entry))
      .map((entry) => {
        const rep = albumArt.get(entry.id);
        const artId = rep?.id || ((entry.art || entry.has_cover) && entry.id);
        return stop(
          computerItemId(entry),
          entry.title || fileName(entry),
          [entry],
          [entry.artist, entry.album].filter(Boolean).join(' \u00b7 '),
          artId,
          undefined,
          rep?.art_ver || entry.art_ver || '',
        );
      });
  } else if (band === 'music') {
    stations = sortBy(albumsOf(musicOf(items)), (album) => album.title)
      .map(({ key, title, tracks, artist, artEntryId }) => stop('album:' + key, title, tracks, artist, artEntryId));
  } else if (band === 'audiobooks') {
    stations = booksOf(audiobooksOf(items)).map(book =>
      stop('book:' + book.key, book.title, book.entries, book.author, book.artEntryId, book));
  } else {
    const videos = videosOf(items);
    const titleOpts = titleSource ? { titleSource } : undefined;
    stations = sortBy(moviesOf(videos), (entry) => videoTitle(entry, titleOpts)).map(entry =>
      single(entry, videoTitle(entry, titleOpts), videoStopDetail(entry)));
    for (const show of showsOf(videos)) {
      for (const entry of show.entries) {
        const code = episodeCode(entry);
        const fallback = `${show.title} ${code}`;
        const label = `${show.title} · ${code}`;
        const title = episodeTitle(entry, titleOpts).trim();
        const titled = title && ![fallback, label].some(text => text.toLowerCase() === title.toLowerCase());
        stations.push(single(entry, titled ? title : fallback, titled ? label : videoStopDetail(entry)));
      }
    }
  }
  const result = indexStops(stations);
  bands.set(key, result);
  return result;
}

export function favoriteComputerStops(all, band, isFavorite) {
  const stations = [];
  for (const station of all.stations) {
    const starred = station.entries.filter(entry => isFavorite(computerItemId(entry)));
    if (!starred.length) continue;
    if (starred.length === station.entries.length) stations.push(station);
    else if (band === 'audiobooks') stations.push({ ...station, starEntries: starred });
    else for (const entry of starred) stations.push(single(entry));
  }
  return indexStops(stations);
}

/** Turn a saved Computer favorite item into a playable Tuner stop for the mixed Favorites band. */
export function mixedComputerFavoriteStop(item, computerItems, { titleSource } = {}) {
  const localId = item?._extra?.computer?.id
    || (typeof item?.id === 'string' && item.id.startsWith('computer:') ? item.id.slice(9) : '');
  const entry = localId && Array.isArray(computerItems)
    ? computerItems.find((candidate) => candidate?.id === localId)
    : null;
  if (entry) {
    const titleOpts = titleSource ? { titleSource } : undefined;
    const liveTitle = entry.kind === 'video' ? videoTitle(entry, titleOpts) : entry.title || fileName(entry);
    const title = liveTitle || item.title;
    const detail = entry.kind === 'video'
      ? videoStopDetail(entry)
      : [entry.artist, entry.album].filter(Boolean).join(' \u00b7 ') || 'Computer';
    return {
      ...single(entry, title, detail),
      id: item.id,
      _mixedKind: entry.kind === 'video' ? 'Computer video' : (isAudiobook(entry) ? 'Audiobook' : 'Computer'),
    };
  }
  return {
    ...item,
    entries: [],
    detail: 'Unavailable',
    _mixedKind: 'Computer',
  };
}

export function activeTunerStop(stations, playingIndex, status, startingId) {
  if (startingId) {
    const index = stations.findIndex(station => station.id === startingId);
    if (index >= 0) return index;
  }
  return status === 'Playing' || status === 'Paused' ? playingIndex : -1;
}

export function computerSelection(station, available) {
  const entries = station.entries.filter(available);
  if (!entries.length) return { message: 'Unavailable' };
  if (station.book) {
    const book = { ...station.book, entries };
    const index = bookResumeIndex(book);
    return index < 0 ? { message: 'The saved file is gone.' } : { entries, index, options: bookPlaybackOptions(book) };
  }
  return { entries, index: 0, options: station.type === 'audio' ? { startAt: 0 } : {} };
}

export function playingBand(item) {
  if (item?.source === 'browser' || item?.stream_kind === 'web') return WEB_BAND;
  if (item?.source !== 'computer') return ['radio', 'tv'].includes(item?.type) ? item.type : '';
  if (item.type === 'video') return 'videos';
  const computer = item._extra?.computer;
  if (item.type !== 'audio' || isAudioSnippet({ kind: 'audio', duration: computer?.duration })) return '';
  return computer?.kind === 'Audiobook' ? 'audiobooks' : 'music';
}

// A decision only. A source load may supply the position later. No player calls.
export function tunerFollow({ item, status, band, source, country, bands, index, starred, group, sources, userChoice, sourceAnswered }) {
  if (userChoice && item) return null;
  if (band === FAVORITES_BAND && bands.includes(FAVORITES_BAND)) {
    if (!item) return { band: FAVORITES_BAND, source, country: '', index: -1, status: 'Stopped' };
    if (index >= 0) return { band: FAVORITES_BAND, source, country: '', index, status };
  }
  const target = playingBand(item);
  if (!bands.includes(target)) return { band, source, country, index: -1, status: item ? status : 'Stopped' };
  const own = isOwnBand(target);
  const sameGroup = group && source === 'favgroup:' + group;
  const favoriteSource = source === 'favorites' || source.startsWith('favgroup:');
  const favoriteMatches = starred && (sameGroup || source === 'favorites');
  const listed = index >= 0 && (own || band === target) && (!favoriteSource || own || favoriteMatches);
  const keepSource = listed || (source === 'all' && (own || (!sourceAnswered && sources.includes(item.source))))
    || favoriteMatches || (!own && source === item.source && !sourceAnswered);
  const nextSource = keepSource ? source : starred ? 'favorites' : sources.includes(item.source) ? item.source : 'all';
  const nextCountry = own || !country || String(item.country || '').toUpperCase() === country || listed ? country : '';
  return { band: target, source: nextSource, country: nextCountry, index: listed ? index : -1, status };
}
