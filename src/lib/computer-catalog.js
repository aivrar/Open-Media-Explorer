// Entries are the local file records returned by the Computer library.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const searchKeys = new WeakMap();
const preparedSearchLists = new WeakSet();
const pathSearchKeys = new WeakMap();
const groupSearchKeys = new WeakMap();
const fileNames = new WeakMap();
const videoTitles = new WeakMap();
const codecNames = {
  aac: 'AAC', alac: 'ALAC', ape: 'APE', flac: 'FLAC', mp3: 'MP3',
  opus: 'Opus', vorbis: 'Vorbis', wavpack: 'WavPack', wmalossless: 'WMA',
};

export function fileName(entry) {
  if (!fileNames.has(entry)) fileNames.set(entry, (entry.rel || '').split('/').pop());
  return fileNames.get(entry);
}
export const computerItemId = (entry) => `computer:${entry.id}`;

export function computerMoveDestinations(moves) {
  const destinations = new Map();
  for (const [from, to] of moves.toReversed()) destinations.set(from, destinations.get(to) ?? to);
  return destinations;
}

export function computerFileKind(entry) {
  if (entry.kind === 'video') return hasEpisode(entry) ? 'Episode' : 'Movie';
  return isAudiobook(entry) ? 'Audiobook' : '';
}

export function computerFileFormat(entry) {
  return entry.kind === 'video' ? (entry.ext || '').toUpperCase() : formatLabel(entry);
}

const nameKey = (text) => String(text ?? '').replace(/^the\s+/i, '');
// The string a name sorts by (a leading "The" left out), for the A-Z index.
export const computerSortName = nameKey;
export const compareNames = (a, b) => collator.compare(nameKey(a), nameKey(b));
const compareNumbers = (a, b) => (Number(a) || 0) - (Number(b) || 0);

export function sortBy(list, key, { numeric = false, descending = false } = {}) {
  const compare = numeric ? compareNumbers : collator.compare;
  const direction = descending ? -1 : 1;
  return list.map((item) => ({ item, value: numeric ? key(item) : nameKey(key(item)) }))
    .sort((a, b) => direction * compare(a.value, b.value))
    .map(({ item }) => item);
}

export const isAudiobook = (entry) => entry.kind === 'audio'
  && (entry.ext?.toLowerCase() === 'm4b' || /audiobook/i.test(entry.genre || ''));

function pathStem(path) {
  const name = path.split('/').at(-1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

// Match casefold expansions such as sharp s to SS, while keeping dotless i distinct.
const foldStem = (stem) => stem.toLowerCase().split('\u0131').map((s) => s.toUpperCase()).join('\u0131');
const isStandardCoverStem = (stem) => /^(?:cover|folder|front|album)$|^albumart/iu.test(stem);

export function prefersEmbeddedCover(entry) {
  if (entry?.kind !== 'audio' || !entry.has_cover || !entry.art?.file) return false;
  const artStem = pathStem(entry.art.file);
  return foldStem(artStem) !== foldStem(pathStem(entry.rel || ''))
    && (isAudiobook(entry) || !isStandardCoverStem(artStem));
}

export const isAudioSnippet = ({ kind, duration }) => kind === 'audio'
  && Number.isFinite(duration) && duration >= 0 && duration < 2;
export const musicOf = (items, { includeSnippets = false } = {}) => items.filter((entry) =>
  isAudioSnippet(entry) ? includeSnippets : entry.kind === 'audio' && !isAudiobook(entry));
export const audiobooksOf = (items) => items.filter((entry) => isAudiobook(entry) && !isAudioSnippet(entry));
export const videosOf = (items) => items.filter((entry) => entry.kind === 'video');

const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export { normalize as normalizeCatalogKey };

function entrySearchKey(entry) {
  let key = searchKeys.get(entry);
  if (key === undefined) {
    const title = normalize(entry.title || '');
    const episode = normalize(entry.episode_title || '');
    const titleKey = [title, episode].join('\n');
    const other = normalize([entry.artist, entry.album, entry.album_artist, entry.genre, fileName(entry)].join('\n'));
    key = { title, episode, titleKey, text: [titleKey, other].join('\n') };
    searchKeys.set(entry, key);
  }
  return key;
}

export function prepareEntrySearch(items) {
  if (preparedSearchLists.has(items)) return;
  for (const entry of items) entrySearchKey(entry);
  preparedSearchLists.add(items);
}

const searchWords = (text) => text.split(/\s+/u).filter(Boolean);
function containsWords(key, words) {
  for (const word of words) {
    if (!key.includes(word)) return false;
  }
  return true;
}

export function groupSearch(text) {
  const words = searchWords(normalize(text));
  return words.length ? (group) => {
    let key = groupSearchKeys.get(group);
    if (key === undefined) {
      key = normalize([group.title, group.author, group.narrator].join('\n'));
      groupSearchKeys.set(group, key);
    }
    return containsWords(key, words);
  } : null;
}

export function entrySearch(text, { paths = false } = {}) {
  const words = searchWords(normalize(text));
  return words.length ? (entry) => {
    let key = paths ? pathSearchKeys.get(entry) : entrySearchKey(entry).text;
    if (key === undefined) {
      key = entrySearchKey(entry).text + '\n' + normalize(entry.rel || '');
      pathSearchKeys.set(entry, key);
    }
    return containsWords(key, words);
  } : null;
}

const searchHitCache = new WeakMap();
const groupHitCache = new WeakMap();
const folderTitleKeys = new WeakMap();

// A query whose words each contain one of the previous query's words can
// only match a subset of the previous hits ("at" -> "atb", "atb" -> "atb x").
const narrows = (previous, words) => previous.every((word) => words.some((next) => next.includes(word)));

/**
 * The entries of `list` that a search matches, by entrySearch's rule (the
 * keys prepareEntrySearch builds). One result per list is cached: the same
 * query costs nothing, and a longer query only re-checks the previous hits.
 * `has(entry)` answers in O(1); `folderHits(folder)` counts the hits inside
 * a folderTree node in O(1) after one prefix-count pass over its root's
 * entries (folders are `start`/`end` ranges of `root.entries`).
 */
export function computerSearchHits(list, text) {
  const words = searchWords(normalize(String(text ?? '')));
  if (!words.length || !list) return null;
  const query = words.join(' ');
  const previous = searchHitCache.get(list);
  if (previous?.query === query) return previous;
  const from = previous && narrows(previous.words, words) ? previous.hits : list;
  const hits = [];
  for (const entry of from) {
    if (containsWords(entrySearchKey(entry).text, words)) hits.push(entry);
  }
  const hitSet = new Set(hits);
  const prefixes = new WeakMap();
  const rootPrefixes = (entries) => {
    let prefix = prefixes.get(entries);
    if (!prefix) {
      prefix = new Uint32Array(entries.length + 1);
      for (let index = 0; index < entries.length; index++) {
        prefix[index + 1] = prefix[index] + (hitSet.has(entries[index]) ? 1 : 0);
      }
      prefixes.set(entries, prefix);
    }
    return prefix;
  };
  const result = {
    query, words, hits, hitSet, rootPrefixes,
    has: (entry) => hitSet.has(entry),
    folderHits(folder) {
      if (!hitSet.size || !Array.isArray(folder?.entries)) return 0;
      const prefix = rootPrefixes(folder.entries);
      const start = Math.max(0, Math.min(folder.start ?? 0, folder.entries.length));
      const end = Math.max(start, Math.min(folder.end ?? folder.entries.length, folder.entries.length));
      return prefix[end] - prefix[start];
    },
  };
  searchHitCache.set(list, result);
  return result;
}

/**
 * Groups (artists, genres) a search shows: those whose name matches first,
 * then those holding a matching entry (`hits` from computerSearchHits), each
 * part in the list's own order. Without `hits` only names match. Cached per
 * list for the last query.
 */
export function searchGroups(groups, text, hits = null) {
  const named = groupSearch(text);
  if (!named) return groups;
  const cached = groupHitCache.get(groups);
  if (cached?.text === text && cached.hits === hits) return cached.result;
  const first = [];
  const more = [];
  for (const group of groups) {
    if (named(group)) first.push(group);
    else if (hits?.hitSet.size && group.entries?.some(hits.has)) more.push(group);
  }
  const result = more.length ? first.concat(more) : first;
  groupHitCache.set(groups, { text, hits, result });
  return result;
}

/** Matches folderTree nodes by their shown title (a rename counts at once). */
export function folderSearch(text) {
  const words = searchWords(normalize(String(text ?? '')));
  return words.length ? (folder) => {
    const title = folder?.title || '';
    let cached = folderTitleKeys.get(folder);
    if (cached?.title !== title) {
      cached = { title, key: normalize(title) };
      folderTitleKeys.set(folder, cached);
    }
    return containsWords(cached.key, words);
  } : null;
}

export function rankedComputerEntries(entries, text, limit, available) {
  const query = normalize(text).trim();
  const words = searchWords(query);
  if (!words.length) return [];
  const prefix = words.join(' ');
  const ranks = [[], [], []];
  for (const entry of entries) {
    if (isAudioSnippet(entry)) continue;
    const { title, episode, titleKey, text: key } = entrySearchKey(entry);
    if (!containsWords(key, words)) continue;
    const rank = title.startsWith(prefix) || episode.startsWith(prefix) ? 0
      : containsWords(titleKey, words) ? 1 : 2;
    const hits = ranks[rank];
    if (hits.length >= limit || !available(entry)) continue;
    hits.push(entry);
    if (rank === 0 && hits.length === limit) break;
  }
  return ranks.flat().slice(0, limit);
}

export function searchEntries(list, text) {
  const matches = entrySearch(text);
  return matches ? list.filter(matches) : list;
}

const directoryOf = (entry) => {
  const path = entry.rel || '';
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
};

function discFolder(directory) {
  return /(?:^|\/)(?:cd|disc|disk)[ ._-]*(\d+)(?:\s*-\s*[^/]+)?$/i.exec(directory);
}

function tagNumber(value) {
  const number = typeof value === 'string' ? Number(/^\s*(\d+)(?:\s*\/\s*\d+)?\s*$/.exec(value)?.[1]) : value;
  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

export const trackNumber = (entry) => tagNumber(entry?.track);

export function discNumber(entry) {
  const disc = tagNumber(entry.disc);
  if (disc) return disc;
  return Number(discFolder(directoryOf(entry))?.[1]) || 1;
}

function albumDirectoryOf(song) {
  const directory = directoryOf(song);
  const disc = discFolder(directory);
  return disc ? directory.slice(0, disc.index) : directory;
}

export function computerAlbumKey(song) {
  return JSON.stringify([song.folder, albumDirectoryOf(song), normalize(song.album?.trim() || 'Unknown album')]);
}

export function compareTracks(a, b) {
  return discNumber(a) - discNumber(b)
    || (trackNumber(a) || Infinity) - (trackNumber(b) || Infinity)
    || collator.compare(fileName(a), fileName(b));
}

export function albumsOf(songs) {
  const groups = new Map();
  for (const song of songs) {
    const title = song.album?.trim() || 'Unknown album';
    const key = computerAlbumKey(song);
    if (!groups.has(key)) groups.set(key, { key, title, tracks: [] });
    groups.get(key).tracks.push(song);
  }
  for (const album of groups.values()) {
    album.tracks.sort(compareTracks);
    const first = album.tracks[0];
    album.artist = '';
    album.year = null;
    album.genre = '';
    album.duration = 0;
    album.artEntryId = '';
    album.added = 0;
    album.format = formatLabel(first);
    const firstFormat = audioFormatKey(first);
    let sharedArtist = first.artist;
    let minBitrate = Infinity;
    let maxBitrate = 0;
    for (const track of album.tracks) {
      album.artist ||= track.album_artist;
      album.year ||= track.year;
      album.genre ||= track.genre;
      album.duration += Number(track.duration) || 0;
      if (track.duration_estimated === true) album.duration_estimated = true;
      album.added = Math.max(album.added, Number(track.mtime) || 0);
      if (!album.artEntryId && !track.error && (track.art || track.has_cover)) album.artEntryId = track.id;
      if (track.artist !== sharedArtist) sharedArtist = '';
      minBitrate = Math.min(minBitrate, Number(track.bitrate) || 0);
      maxBitrate = Math.max(maxBitrate, Number(track.bitrate) || 0);
      if (audioFormatKey(track) !== firstFormat) album.format = 'Mixed';
    }
    const bitrateAgrees = minBitrate > 0 && maxBitrate <= minBitrate * 1.05;
    if (album.format !== 'Mixed' && !bitrateAgrees) album.format = formatLabel({ ...first, bitrate: 0 });
    album.formatDetails = formatDetails(first, { includeBitrate: bitrateAgrees });
    album.artist ||= sharedArtist || 'Various Artists';
    album.showTrackArtist = sharedArtist !== album.artist;
    album.year ||= null;
    album.genre ||= '';
    album.error = album.tracks.find(({ error }) => error)?.error;
    album.artError = album.artEntryId ? '' : album.error;
  }
  return [...groups.values()];
}

const khz = (rate) => Number((rate / 1_000).toFixed(1));
const kbps = (rate) => Math.round(rate / 1_000);
const dsdLabel = (entry) => entry.sample_rate >= 2_822_400
  ? `DSD${Math.round(entry.sample_rate / 44_100)}` : 'DSD';
const isDsd = (codec) => codec.startsWith('dsd_') || codec === 'dst';
const knownCodec = (codec) => Object.hasOwn(codecNames, codec) || codec.startsWith('pcm_');
const codecLabel = (entry, codec) => (Object.hasOwn(codecNames, codec) ? codecNames[codec] : '')
  || (entry.ext || (codec.startsWith('pcm_') ? 'PCM' : codec)).toUpperCase();

export function formatLabel(entry) {
  const codec = (entry.acodec || '').toLowerCase();
  if (isDsd(codec)) return dsdLabel(entry);
  const name = codecLabel(entry, codec);
  if (!knownCodec(codec)) return name;
  if (entry.lossless) {
    const { bits, sample_rate: rate } = entry;
    const resolution = bits && rate ? `${bits}/${khz(rate)}`
      : bits ? `${bits}-bit` : rate ? `${khz(rate)} kHz` : '';
    return [name, resolution].filter(Boolean).join(' ');
  }
  return entry.bitrate ? `${name} ${kbps(entry.bitrate)} kbps` : name;
}

const audioFormatKey = (entry) => [
  (entry.acodec || entry.ext || '').toLowerCase(), Number(entry.bits) || 0, Number(entry.sample_rate) || 0,
].join('/');

export const bitrateText = (entry) => entry.bitrate ? `${kbps(entry.bitrate).toLocaleString()} kbps` : '';

export function formatDetails(entry, { includeBitrate = true } = {}) {
  const codec = (entry.acodec || '').toLowerCase();
  const channels = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' };
  return [
    isDsd(codec) ? dsdLabel(entry) : codecLabel(entry, codec),
    entry.bits && `${entry.bits}-bit`,
    entry.sample_rate && `${khz(entry.sample_rate)} kHz`,
    entry.channels && (channels[entry.channels] || `${entry.channels} ch`),
    includeBitrate && bitrateText(entry),
  ].filter(Boolean).join(' \u00b7 ');
}

export function durationText(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '';
  if (seconds > 0 && seconds < 1) return '<1 s';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3_600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function entryDurationText(entry) {
  const length = durationText(entry.duration);
  return length && entry.duration_estimated === true ? `~${length}` : length;
}

export function durationTooltip(entry) {
  return entry.duration > 0 && entry.duration_estimated === true ? 'Estimated length' : '';
}

export function totalLengthText(entry, includeDays = false) {
  if (!(entry.duration > 0)) return '';
  const length = totalDurationText(entry.duration, includeDays);
  return entry.duration_estimated === true ? `~${length}` : length;
}

export function totalDurationText(seconds, includeDays = false) {
  if (seconds > 0 && seconds < 1) return '<1 s';
  if (seconds < 60) return `${Math.floor(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (includeDays && hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days} ${days === 1 ? 'day' : 'days'}${hours % 24 ? ` ${hours % 24} h` : ''}`;
  }
  return hours ? `${hours} h ${String(minutes % 60).padStart(2, '0')} min` : `${minutes} min`;
}

// The file name without its extension, for the File name title choice.
export function videoFileNameTitle(entry) {
  const name = fileName(entry);
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot).trim() : '') || name;
}

export function videoTitle(entry, { titleSource = 'metadata' } = {}) {
  if (titleSource === 'filename') return videoFileNameTitle(entry) || entry.title || fileName(entry);
  if (!videoTitles.has(entry)) {
    const title = entry.title || fileName(entry);
    videoTitles.set(entry, hasEpisode(entry) ? [showName(entry), episodeCode(entry)].join(' \u00b7 ') : title);
  }
  return videoTitles.get(entry);
}

export function videoQuality(entry, technical) {
  const height = entry.height;
  const quality = height >= 2160 ? '4K' : height >= 1080 ? '1080p' : height >= 720 ? '720p' : height > 0 ? 'SD' : '';
  return [quality, technical && entry.vcodec?.toUpperCase()].filter(Boolean).join(' \u00b7 ');
}

export function sizeText(size) {
  if (size == null || size < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    unit++;
    size /= 1024;
  }
  return `${size.toLocaleString(undefined, { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

export const pluralCount = (count, noun, plural = `${noun}s`) =>
  `${count.toLocaleString()} ${count === 1 ? noun : plural}`;

export { normalize as computerGroupKey };

function groupEntries(entries, namesFor, keyFor = (_, name) => normalize(name)) {
  const groups = new Map();
  for (const entry of entries) {
    for (const name of namesFor(entry)) {
      const key = keyFor(entry, name);
      if (!groups.has(key)) groups.set(key, { key, title: name, entries: [] });
      const group = groups.get(key);
      group.entries.push(entry);
      group.error ||= entry.error;
    }
  }
  return [...groups.values()];
}

function sortGroups(groups, last) {
  return groups.sort((a, b) => Number(a.key === last) - Number(b.key === last) || compareNames(a.title, b.title));
}

const compareNewestAlbums = (a, b) => compareNumbers(b.year, a.year) || compareNames(a.title, b.title);

export function newestAlbums(albums) {
  return [...albums].sort(compareNewestAlbums);
}

// Keep the original item for playback, but rank its group by the newest file in any copy.
function recentItems(items, limit, { keyOf, timeOf, compareCopies, breakTie }) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const time = Number(timeOf(item)) || 0;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { item, time });
    } else {
      group.time = Math.max(group.time, time);
      if (compareCopies(item, group.item) < 0) group.item = item;
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.time - a.time || (breakTie ? breakTie(a.item, b.item) : 0))
    .slice(0, limit).map(group => group.item);
}

function recentName(name) {
  return normalize((name || '').normalize('NFKC'))
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[\p{Pd}\u2212]/gu, '-').replace(/\s+/g, ' ').trim();
}

function recentAlbumKey(album) {
  const artist = recentName(album.artist);
  let title = recentName(album.title);
  if (artist && artist !== 'various artists' && title.startsWith(artist)) {
    const suffix = title.slice(artist.length).match(/^\s*[-:\/|]\s*(\S.*)$/);
    if (suffix) title = suffix[1];
  }
  if (!title || title === 'unknown album') {
    const directory = album.tracks?.length ? albumDirectoryOf(album.tracks[0]) : '';
    return directory ? artist + '\0unknown album\0' + directory : album;
  }
  return artist + '\0' + title;
}

const compareFlags = (a, b) => Number(Boolean(a)) - Number(Boolean(b));
const entryOffline = entry => entry?.offline;

export function recentMusicAlbums(albums, limit = 12, offline = entryOffline) {
  // All tracks in an album share a root folder.
  const unavailable = album => offline(album.tracks?.[0]);
  return recentItems(albums, limit, {
    keyOf: recentAlbumKey,
    timeOf: album => album.added,
    compareCopies: (a, b) => compareFlags(unavailable(a), unavailable(b))
      || compareFlags(a.error, b.error)
      || compareFlags(b.artEntryId, a.artEntryId)
      || (b.tracks?.length || 0) - (a.tracks?.length || 0)
      || compareNumbers(b.added, a.added)
      || compareNewestAlbums(a, b),
    breakTie: compareNewestAlbums,
  });
}

export function recentMovieEntries(movies, limit = 8, offline = entryOffline) {
  return recentItems(movies, limit, {
    keyOf(movie) {
      const { entry } = movie;
      // The title preference and the "Unknown movie" label are display only.
      const title = recentName(entry.title) || recentName(videoFileNameTitle(entry));
      const year = Number(entry.year) || '';
      return title ? title + '\0' + year : movie;
    },
    timeOf: movie => movie.entry.mtime,
    compareCopies: (a, b) => compareFlags(offline(a.entry), offline(b.entry))
      || compareFlags(a.entry.error, b.entry.error)
      || compareNumbers(b.entry.mtime, a.entry.mtime),
  });
}

export const musicArtistName = entry => entry.album_artist?.trim() || entry.artist?.trim() || 'Various Artists';

export function artistsOf(songs) {
  const artists = groupEntries(songs, (entry) => [musicArtistName(entry)]);
  for (const artist of artists) {
    artist.songs = sortBy(artist.entries, (song) => song.title || fileName(song));
    artist.albums = newestAlbums(albumsOf(artist.entries));
    artist.artEntryId = artist.albums.find((album) => album.artEntryId)?.artEntryId || '';
    artist.artError = artist.artEntryId ? '' : artist.error;
  }
  return sortGroups(artists, 'various artists');
}

function genreLabels(value) {
  return (value || '').split(/[;,]/u).flatMap((label) => {
    const parts = label.split('/').map((part) => part.trim());
    if (parts.every((part) => part.length >= 3)) return parts;
    return parts.some(Boolean) ? [label.trim()] : [];
  }).filter(Boolean);
}

export function musicGenreNames(entry) {
  const names = genreLabels(entry.genre);
  return names.length ? new Map(names.map((name) => [normalize(name), name])).values() : ['Unknown'];
}

export function genresOf(songs) {
  const genres = groupEntries(songs, musicGenreNames);
  for (const genre of genres) {
    genre.artEntryId = genre.entries.find((entry) => !entry.error && (entry.art || entry.has_cover))?.id || '';
    genre.artError = genre.artEntryId ? '' : genre.error;
  }
  return sortGroups(genres, 'unknown');
}

// The art endpoint can use any indexed media below a folder. Match its
// candidate rules using the metadata from the existing library snapshot.
export function folderArtAnchors(entries) {
  const anchors = new Map();
  function add(entry, keys) {
    for (const key of keys) {
      const current = anchors.get(key);
      if (!current || entry.id < current) anchors.set(key, entry.id);
    }
  }
  for (const entry of entries) {
    if (!entry.error && !isAudioSnippet(entry) && (entry.art?.file || entry.has_cover || entry.kind === 'video')) {
      add(entry, computerFolderKeys(entry));
    }
    for (const rel of entry.folder_art || []) {
      add(entry, computerFolderKeys({ folder: entry.folder, rel }));
    }
  }
  return anchors;
}

// Each folder stores a range of its root's path-ordered entries and its direct files.
export function folderTree(saved, entries, { folderName } = {}) {
  const roots = saved.map(({ id, path, available }) => {
    const defaultTitle = path.split(/[\\/]/u).filter(Boolean).at(-1) || path;
    const key = JSON.stringify([id]);
    const customTitle = folderName?.(key) || '';
    return {
      key: id, offline: available === false, defaultTitle, customTitle,
      title: customTitle || defaultTitle, path,
      parent: null, children: new Map(), files: [], trackCount: 0,
    };
  });
  const rootIds = new Set(roots.map((root) => root.key));
  const names = new Map();
  for (const root of roots) {
    if (root.customTitle) continue;
    const key = normalize(root.title);
    names.set(key, (names.get(key) || 0) + 1);
  }
  for (const root of roots) {
    if (!root.customTitle && names.get(normalize(root.title)) > 1) root.title += ` (${root.path})`;
  }
  const paths = new Map();
  for (const entry of entries) {
    if (!rootIds.has(entry.folder)) continue;
    if (!paths.has(entry.folder)) paths.set(entry.folder, []);
    paths.get(entry.folder).push({ entry, segments: (entry.rel || '').split('/') });
  }
  const nodes = new Map();
  for (const root of roots) {
    const id = root.key;
    const ordered = paths.get(id) || [];
    ordered.sort((a, b) => {
      for (let i = 0; i < Math.min(a.segments.length, b.segments.length); i++) {
        const first = a.segments[i];
        const second = b.segments[i];
        if (first !== second) return collator.compare(first, second) || (first < second ? -1 : 1);
      }
      return a.segments.length - b.segments.length;
    });
    // Keep directory ranges intact, even when filenames interleave with
    // subfolders. Only reorder the audio slots of the same directory.
    const slots = new Map();
    for (const slot of ordered) {
      const { entry } = slot;
      if (entry.kind !== 'audio' || isAudiobook(entry) || isAudioSnippet(entry)) continue;
      const directory = directoryOf(entry);
      if (!slots.has(directory)) slots.set(directory, []);
      slots.get(directory).push(slot);
    }
    for (const group of slots.values()) {
      if (group.length < 2 || !group.some(({ entry }) => tagNumber(entry.track) || tagNumber(entry.disc))) continue;
      const sorted = group.map(({ entry }) => entry).sort(compareTracks);
      group.forEach((slot, index) => { slot.entry = sorted[index]; });
    }
    root.entries = ordered.map(({ entry }) => entry);
    root.start = 0;
    root.end = ordered.length;
    root.key = JSON.stringify([id]);
    nodes.set(root.key, root);
    const snippets = new Map();
    ordered.forEach(({ entry, segments }, index) => {
      const snippet = isAudioSnippet(entry);
      let node = root;
      if (!snippet) node.trackCount++;
      for (let depth = 0; depth < segments.length - 1; depth++) {
        const segment = segments[depth];
        if (!node.children.has(segment)) {
          const key = JSON.stringify([id, ...segments.slice(0, depth + 1)]);
          const customTitle = folderName?.(key) || '';
          const child = {
            key, offline: root.offline, defaultTitle: segment, customTitle,
            title: customTitle || segment,
            path: `${node.path.replace(/[\\/]$/u, '')}\\${segment}`, parent: node,
            children: new Map(), files: [],
            entries: root.entries, start: index, trackCount: 0,
          };
          node.children.set(segment, child);
          nodes.set(key, child);
        }
        node = node.children.get(segment);
        node.end = index + 1;
        if (!snippet) node.trackCount++;
      }
      if (snippet) {
        if (!snippets.has(node)) snippets.set(node, []);
        snippets.get(node).push(entry);
      } else node.files.push(entry);
    });
    for (const [node, files] of snippets) node.files = node.files.concat(files);
  }
  sortGroups(roots);
  return { roots, nodes, entries: roots.flatMap((root) => root.entries) };
}

const hasEpisode = (entry) => entry.season != null || entry.episode != null;
export const episodeTitle = (entry, { titleSource = 'metadata' } = {}) => (titleSource === 'filename'
  ? videoFileNameTitle(entry)
  : entry.episode_title
    ?? (entry.title?.trim().toLowerCase() !== showName(entry).toLowerCase() ? entry.title?.trim() || '' : ''));
export const moviesOf = (videos) => videos.filter((entry) => !hasEpisode(entry));

export function computerFolderKeys(entry) {
  const parts = [entry.folder, ...(entry.rel || '').split('/').slice(0, -1)];
  return parts.map((_, index) => JSON.stringify(parts.slice(0, index + 1)));
}

export function computerFileSubtitle(entry) {
  if (entry.kind === 'video') {
    return hasEpisode(entry) ? showName(entry) : directoryOf(entry).split('/').at(-1) || '';
  }
  return [entry.artist, entry.album].filter(Boolean).join(' - ');
}

const episodePattern = /(?<![A-Za-z0-9])S(\d{1,3})E(\d{1,3})(?:[ ._-]*E(\d{1,3})(?!\d))?(?!\d)/iu;

function seriesDirectory(entry) {
  return directoryOf(entry).replace(/(?:^|\/)(?:(?:season|staffel|s)[ ._-]*\d+|specials)$/iu, '');
}

function showName(entry) {
  const stem = fileName(entry).replace(/\.[^.]+$/u, '').replace(/[._]/gu, ' ');
  for (const label of [stem, entry.title || '']) {
    const episode = episodePattern.exec(label);
    if (!episode) continue;
    const name = label.slice(0, episode.index).replace(/[._]/gu, ' ').trim()
      .replace(/[\s([-]+$/u, '').replace(/\s+/gu, ' ').trim();
    if (name) return name;
  }
  const directory = seriesDirectory(entry);
  return (episodePattern.test(stem) && directory.split('/').at(-1))
    || entry.title?.trim() || stem || 'Unknown show';
}

export function episodeCode(entry) {
  const pad = (number) => String(number).padStart(2, '0');
  const last = episodePattern.exec(fileName(entry))?.[3];
  return `${entry.season == null ? '' : `S${pad(entry.season)}`}${entry.episode == null ? '' : `E${pad(entry.episode)}`}${last == null ? '' : `-E${pad(last)}`}`;
}

export function computerShowKey(entry, name = showName(entry)) {
  return JSON.stringify([entry.folder, seriesDirectory(entry), normalize(name)]);
}

export function showsOf(videos) {
  const shows = groupEntries(videos.filter(hasEpisode), (entry) => [showName(entry)], computerShowKey);
  for (const show of shows) {
    const entries = show.entries.sort((a, b) => (a.season ?? Infinity) - (b.season ?? Infinity)
      || (a.episode ?? Infinity) - (b.episode ?? Infinity) || collator.compare(a.rel, b.rel));
    const seasons = new Map();
    const rows = new Map();
    for (const [index, entry] of entries.entries()) {
      const { season } = entry;
      if (!seasons.has(season)) {
        seasons.set(season, []);
        rows.set(season, { heading: season == null ? 'Episodes' : `Season ${season}`, episodes: [] });
      }
      seasons.get(season).push(entry);
      rows.get(season).episodes.push({ entry, index });
    }
    show.seasons = seasons;
    show.rows = [...rows.values()];
    const coverEntry = entries.find((entry) => !entry.error && (entry.art || entry.has_cover))
      || entries.find((entry) => !entry.error)
      || entries[0];
    show.artEntryId = coverEntry.id;
    show.artError = coverEntry.error || '';
  }
  return sortGroups(shows);
}

const videoCodecNames = { h264: 'H.264', hevc: 'HEVC', eac3: 'E-AC-3', ac3: 'AC-3', truehd: 'TrueHD', dts: 'DTS' };
export const movieCodec = (codec) => (Object.hasOwn(videoCodecNames, codec) && videoCodecNames[codec])
  || codec?.toUpperCase() || '';
export const movieCodecs = (entry) => [movieCodec(entry.vcodec), movieCodec(entry.acodec)].filter(Boolean).join(' \u00b7 ');
export const audioLayout = (channels) => ({ 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' })[channels]
  || (channels > 0 ? `${channels} ch` : '');

export function movieResolution({ width, height }) {
  // Wide releases retain their resolution label after black bars are removed.
  if (width >= 3840 || height >= 2160) return '4K';
  if (width >= 1920 || height >= 1080) return '1080p';
  if (width >= 1280 || height >= 720) return '720p';
  return width > 0 || height > 0 ? 'SD' : '';
}

export function movieBadges(entry) {
  const { pix_fmt: pixel = '', bits, vcodec = '', channels } = entry;
  const tenBit = /p10/i.test(pixel) || (/^(hevc|av1)$/i.test(vcodec) && (bits === 10 || /10(?:le|be)?$/i.test(pixel)));
  return [movieResolution(entry), tenBit && '10-bit', channels > 2 && audioLayout(channels)].filter(Boolean);
}

export const bookFileOrder = (entry) => [discNumber(entry), tagNumber(entry.track), entry.rel || ''];
export const compareBookFileOrder = (a, b) => a[0] - b[0] || a[1] - b[1] || collator.compare(a[2], b[2]);

const bookAuthor = (entry) => entry.artist?.trim() || entry.album_artist?.trim() || '';
const partNumber = /^(?:(?:part|pt|disc|disk|cd|track|chapter|ch|vol|volume|file|side|book)[ ._-]*\d+|\d+)(?:\s*(?:of|\/)\s*\d+)?$/iu;

function isPartLikeTitle(title, album) {
  const name = normalize(title?.trim() || '');
  const prefix = normalize(album?.trim() || '');
  if (!name || name === prefix || partNumber.test(name)) return true;
  if (!prefix || !name.startsWith(prefix)) return false;
  const suffix = name.slice(prefix.length);
  const part = suffix.replace(/^[\s:._\u2013\u2014-]+/u, '');
  return part.length < suffix.length && partNumber.test(part);
}

// A descriptive m4b title can identify a novel within an author or series folder.
function bookGroupInfo(entry) {
  const album = entry.album?.trim();
  if (entry.ext?.toLowerCase() !== 'm4b') {
    return album ? { title: album, key: JSON.stringify([normalize(album), normalize(bookAuthor(entry))]) } : null;
  }
  const dir = directoryOf(entry);
  const parent = dir.split('/').at(-1).trim();
  if (!album) {
    const title = entry.title?.trim() || pathStem(entry.rel || '');
    if (title && isPartLikeTitle(title, parent)) {
      return {
        title: parent || title,
        key: JSON.stringify(['folder', entry.folder || '', dir, normalize(bookAuthor(entry))]),
      };
    }
    return null;
  }
  const albumKey = normalize(album);
  if (isPartLikeTitle(entry.title, album)) {
    return { title: album, key: JSON.stringify([albumKey, normalize(bookAuthor(entry))]) };
  }
  const numberedPart = tagNumber(entry.track) > 0 || tagNumber(entry.disc) > 0 || Number(entry.track_total) > 1;
  if (albumKey === normalize(bookAuthor(entry)) || albumKey === normalize(parent)
      || (!numberedPart && Array.isArray(entry.chapters) && entry.chapters.length > 0)) return null;
  return { title: album, key: JSON.stringify([albumKey, normalize(bookAuthor(entry))]) };
}

export function computerBookTitle(entry) {
  return bookGroupInfo(entry)?.title || entry.title?.trim()
    || (entry.ext?.toLowerCase() === 'm4b' && pathStem(entry.rel || '')) || fileName(entry) || 'Unknown book';
}

export function computerBookKey(entry) {
  return bookGroupInfo(entry)?.key || JSON.stringify([entry.id]);
}

function cleanBookGenres(labels) {
  const specific = new Map();
  let taggedAudiobook = false;
  for (const name of labels) {
    const key = normalize(name);
    if (key === 'audiobook' || key === 'audiobooks') taggedAudiobook = true;
    else if (!specific.has(key)) specific.set(key, name);
  }
  return specific.size ? [...specific.values()] : taggedAudiobook ? ['Audiobook'] : [];
}

export function bookTags(entries) {
  const labels = entries.flatMap(entry => [...genreLabels(entry.genre), ...genreLabels(entry.theme)]);
  return {
    author: bookAuthor(entries[0]),
    genres: cleanBookGenres(labels),
  };
}

export function booksOf(entries) {
  const books = new Map();
  for (const entry of entries) {
    const group = bookGroupInfo(entry);
    const key = group?.key || JSON.stringify([entry.id]);
    if (!books.has(key)) books.set(key, {
      key, title: group?.title || computerBookTitle(entry),
      entries: [], duration: 0, added: Number(entry.mtime) || 0,
    });
    const book = books.get(key);
    book.entries.push(entry);
    book.narrator ||= entry.composer?.trim();
    book.duration += Number(entry.duration) || 0;
    book.added = Math.max(book.added, Number(entry.mtime) || 0);
    if (entry.duration_estimated === true) book.duration_estimated = true;
    book.error ||= entry.error;
    if (!book.artEntryId && !entry.error && (entry.art || entry.has_cover)) book.artEntryId = entry.id;
  }
  for (const book of books.values()) {
    Object.assign(book, bookTags(book.entries));
    book.artError = book.artEntryId ? '' : book.error;
    book.entries.sort((a, b) => compareBookFileOrder(bookFileOrder(a), bookFileOrder(b)));
  }
  return sortGroups([...books.values()]);
}

function groupBooks(books, namesFor, last) {
  const groups = groupEntries(books, namesFor);
  for (const group of groups) {
    group.books = group.entries.sort((a, b) => compareNames(a.title, b.title));
    group.entries = group.books.flatMap((book) => book.entries);
    group.duration = group.books.reduce((sum, book) => sum + (book.duration || 0), 0);
    group.duration_estimated = group.books.some((book) => book.duration_estimated === true);
    group.artEntryId = group.books.find((book) => book.artEntryId)?.artEntryId || '';
    group.artError = group.artEntryId ? '' : group.error;
  }
  return sortGroups(groups, last);
}

export const bookAuthorName = book => book.author?.trim() || 'Unknown author';
export const bookGenreNames = book => book.genres?.length ? book.genres : ['Unknown'];

export function bookAuthorsOf(books) {
  return groupBooks(books, (book) => [bookAuthorName(book)], 'unknown author');
}

export function bookGenresOf(books) {
  return groupBooks(books, bookGenreNames, 'unknown');
}
