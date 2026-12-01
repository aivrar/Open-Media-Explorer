import {
  albumsOf, audiobooksOf, booksOf, computerItemId, episodeCode, episodeTitle, fileName,
  isAudiobook, isAudioSnippet, moviesOf, musicOf, showsOf, sortBy, totalLengthText, videosOf, videoTitle,
} from '../lib/computer-catalog.js';
import { bookPlaybackOptions, bookResumeIndex } from '../lib/computer-play.js';
import { isTabShown } from '../lib/top-tabs.js';

export const ownBands = [
  { id: 'music', label: 'Music' }, { id: 'videos', label: 'Videos' }, { id: 'audiobooks', label: 'Audiobooks' },
];
export const WEB_BAND = 'web';
export const FAVORITES_BAND = 'favorites';
export const isOwnBand = (band) => ownBands.some(({ id }) => id === band);
export const isWebBand = (band) => band === WEB_BAND;
export const isFavoritesBand = (band) => band === FAVORITES_BAND;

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
  if (isTabShown('computer', settings)) {
    const { available } = libraryIndex(items);
    for (const { id } of ownBands) if (available.has(id)) bands.push(id);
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
export function computerStops(items, band, { musicView = 'albums' } = {}) {
  const { bands } = libraryIndex(items);
  const key = band === 'music' && musicView === 'songs' ? 'music:songs' : band;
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
    stations = sortBy(moviesOf(videos), videoTitle).map(entry =>
      single(entry, videoTitle(entry), videoStopDetail(entry)));
    for (const show of showsOf(videos)) {
      for (const entry of show.entries) {
        const code = episodeCode(entry);
        const fallback = `${show.title} ${code}`;
        const label = `${show.title} · ${code}`;
        const title = episodeTitle(entry).trim();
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
export function mixedComputerFavoriteStop(item, computerItems) {
  const localId = item?._extra?.computer?.id
    || (typeof item?.id === 'string' && item.id.startsWith('computer:') ? item.id.slice(9) : '');
  const entry = localId && Array.isArray(computerItems)
    ? computerItems.find((candidate) => candidate?.id === localId)
    : null;
  if (entry) {
    const liveTitle = entry.kind === 'video' ? videoTitle(entry) : entry.title || fileName(entry);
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
