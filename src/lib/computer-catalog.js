// Entries are the local file records returned by the Computer library.
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const searchKeys = new WeakMap();
const codecNames = {
  aac: 'AAC', alac: 'ALAC', ape: 'APE', flac: 'FLAC', mp3: 'MP3',
  opus: 'Opus', vorbis: 'Vorbis', wavpack: 'WavPack', wmalossless: 'WMA',
};

export const fileName = (entry) => (entry.rel || '').split('/').pop();
const nameKey = (text) => String(text ?? '').replace(/^the\s+/i, '');
export const compareNames = (a, b) => collator.compare(nameKey(a), nameKey(b));
const compareNumbers = (a, b) => (Number(a) || 0) - (Number(b) || 0);

export function sortBy(list, key, { numeric = false, descending = false } = {}) {
  const compare = numeric ? compareNumbers : collator.compare;
  const direction = descending ? -1 : 1;
  return list.map((item) => ({ item, value: numeric ? key(item) : nameKey(key(item)) }))
    .sort((a, b) => direction * compare(a.value, b.value))
    .map(({ item }) => item);
}

const isAudiobook = (entry) => entry.kind === 'audio'
  && (entry.ext?.toLowerCase() === 'm4b' || /audiobook/i.test(entry.genre || ''));
export const musicOf = (items) => items.filter((entry) => entry.kind === 'audio' && !isAudiobook(entry));
export const audiobooksOf = (items) => items.filter(isAudiobook);
export const videosOf = (items) => items.filter((entry) => entry.kind === 'video');

const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function entrySearchKey(entry) {
  let key = searchKeys.get(entry);
  if (key === undefined) {
    key = normalize([entry.title, entry.artist, entry.album, entry.album_artist, entry.genre, fileName(entry)].join('\n'));
    searchKeys.set(entry, key);
  }
  return key;
}

export function prepareEntrySearch(items) {
  for (const entry of items) entrySearchKey(entry);
}

const searchWords = (text) => normalize(text).trim().split(/\s+/u).filter(Boolean);

export function nameSearch(text) {
  const words = searchWords(text);
  return (name) => {
    if (!words.length) return true;
    const key = normalize(name);
    return words.every((word) => key.includes(word));
  };
}

export function entrySearch(text, { paths = false } = {}) {
  const words = searchWords(text);
  return words.length ? (entry) => {
    const key = paths ? `${entrySearchKey(entry)}\n${normalize(entry.rel || '')}` : entrySearchKey(entry);
    return words.every((word) => key.includes(word));
  } : null;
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

export function discNumber(entry) {
  if (entry.disc > 0) return Number(entry.disc);
  return Number(discFolder(directoryOf(entry))?.[1]) || 1;
}

export function albumsOf(songs) {
  const groups = new Map();
  for (const song of songs) {
    const directory = directoryOf(song);
    const title = song.album?.trim() || 'Unknown album';
    const disc = discFolder(directory);
    const albumDirectory = disc ? directory.slice(0, disc.index) : directory;
    const key = JSON.stringify([song.folder, albumDirectory, normalize(title)]);
    if (!groups.has(key)) groups.set(key, { key, title, tracks: [] });
    groups.get(key).tracks.push(song);
  }
  for (const album of groups.values()) {
    const discs = album.tracks.map((track) => ({
      track, disc: discNumber(track), name: fileName(track),
    }));
    discs.sort((a, b) => a.disc - b.disc || compareNumbers(a.track.track, b.track.track)
      || collator.compare(a.name, b.name));
    album.tracks = discs.map(({ track }) => track);
    const first = album.tracks[0];
    album.artist = '';
    album.year = null;
    album.genre = '';
    album.duration = 0;
    album.artEntryId = '';
    album.added = 0;
    album.format = formatLabel(first);
    let sharedArtist = first.artist;
    for (const track of album.tracks) {
      album.artist ||= track.album_artist;
      album.year ||= track.year;
      album.genre ||= track.genre;
      album.duration += Number(track.duration) || 0;
      album.added = Math.max(album.added, Number(track.mtime) || 0);
      if (!album.artEntryId && (track.art || track.has_cover)) album.artEntryId = track.id;
      if (track.artist !== sharedArtist) sharedArtist = '';
      if (album.format !== 'Mixed' && formatLabel(track) !== album.format) album.format = 'Mixed';
    }
    album.artist ||= sharedArtist || 'Various Artists';
    album.year ||= null;
    album.genre ||= '';
    album.error = album.tracks.find(({ error }) => error)?.error;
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

export function formatDetails(entry) {
  const codec = (entry.acodec || '').toLowerCase();
  const channels = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' };
  return [
    isDsd(codec) ? dsdLabel(entry) : codecLabel(entry, codec),
    entry.bits && `${entry.bits}-bit`,
    entry.sample_rate && `${khz(entry.sample_rate)} kHz`,
    entry.channels && (channels[entry.channels] || `${entry.channels} ch`),
    entry.bitrate && `${kbps(entry.bitrate).toLocaleString()} kbps`,
  ].filter(Boolean).join(' · ');
}

export function durationText(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds)) || Number(seconds) < 0) return '';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3_600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function totalDurationText(seconds, includeDays = false) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (includeDays && hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days} ${days === 1 ? 'day' : 'days'}${hours % 24 ? ` ${hours % 24} h` : ''}`;
  }
  return [hours && `${hours} h`, (minutes % 60 || !hours) && `${minutes % 60} min`].filter(Boolean).join(' ');
}

export function videoTitle(entry) {
  const title = entry.title || fileName(entry);
  if (entry.season == null || entry.episode == null) return title;
  return `${title} · S${String(entry.season).padStart(2, '0')}E${String(entry.episode).padStart(2, '0')}`;
}

export function videoQuality(entry, technical) {
  const height = entry.height;
  const quality = height >= 2160 ? '4K' : height >= 1080 ? '1080p' : height >= 720 ? '720p' : height > 0 ? 'SD' : '';
  return [quality, technical && entry.vcodec?.toUpperCase()].filter(Boolean).join(' · ');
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

function groupEntries(entries, namesFor) {
  const groups = new Map();
  for (const entry of entries) {
    for (const name of namesFor(entry)) {
      const key = normalize(name);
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

export function newestAlbums(albums) {
  return [...albums].sort((a, b) => compareNumbers(b.year, a.year) || compareNames(a.title, b.title));
}

export function artistsOf(songs) {
  const artists = groupEntries(songs, (entry) => [entry.album_artist?.trim() || entry.artist?.trim() || 'Various Artists']);
  for (const artist of artists) {
    artist.albums = newestAlbums(albumsOf(artist.entries));
    artist.artEntryId = artist.albums[0].artEntryId;
  }
  return sortGroups(artists, 'various artists');
}

export function genresOf(songs) {
  const genres = groupEntries(songs, (entry) => {
    const names = (entry.genre || '').split(/[;,/]/u).map((name) => name.trim()).filter(Boolean);
    return names.length ? new Map(names.map((name) => [normalize(name), name])).values() : ['Unknown'];
  });
  return sortGroups(genres, 'unknown');
}

// Each folder stores a range of its root's path-ordered entries and its direct files.
export function folderTree(saved, entries) {
  const roots = saved.map(({ id, path }) => ({
    key: id, title: path.split(/[\\/]/u).filter(Boolean).at(-1) || path, path,
    parent: null, children: new Map(), files: [],
  }));
  const rootIds = new Set(roots.map((root) => root.key));
  const names = new Map();
  for (const root of roots) {
    const key = normalize(root.title);
    names.set(key, (names.get(key) || 0) + 1);
  }
  for (const root of roots) {
    if (names.get(normalize(root.title)) > 1) root.title += ` (${root.path})`;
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
    root.entries = ordered.map(({ entry }) => entry);
    root.start = 0;
    root.end = ordered.length;
    root.key = JSON.stringify([id]);
    nodes.set(root.key, root);
    ordered.forEach(({ entry, segments }, index) => {
      let node = root;
      root.error ||= entry.error;
      for (let depth = 0; depth < segments.length - 1; depth++) {
        const segment = segments[depth];
        if (!node.children.has(segment)) {
          const key = JSON.stringify([id, ...segments.slice(0, depth + 1)]);
          const child = {
            key, title: segment, path: `${node.path.replace(/[\\/]$/u, '')}\\${segment}`, parent: node,
            children: new Map(), files: [],
            entries: root.entries, start: index,
          };
          node.children.set(segment, child);
          nodes.set(key, child);
        }
        node = node.children.get(segment);
        node.end = index + 1;
        node.error ||= entry.error;
      }
      node.files.push(entry);
    });
  }
  return { roots: sortGroups(roots), nodes };
}

const hasEpisode = (entry) => entry.season != null || entry.episode != null;
export const moviesOf = (videos) => videos.filter((entry) => !hasEpisode(entry));

function showName(entry) {
  const stem = fileName(entry).replace(/\.[^.]+$/u, '').replace(/[._]/gu, ' ');
  for (const label of [stem, entry.title || '']) {
    const episode = /\bS\d{1,3}E\d{1,3}(?!\d)/iu.exec(label);
    if (!episode) continue;
    const name = label.slice(0, episode.index).replace(/[._]/gu, ' ').trim()
      .replace(/[\s([-]+$/u, '').replace(/\s+/gu, ' ').trim();
    if (name) return name;
  }
  return entry.title?.trim() || stem || 'Unknown show';
}

export function episodeCode(entry) {
  const pad = (number) => String(number).padStart(2, '0');
  return `${entry.season == null ? '' : `S${pad(entry.season)}`}${entry.episode == null ? '' : `E${pad(entry.episode)}`}`;
}

export function showsOf(videos) {
  const shows = groupEntries(videos.filter(hasEpisode), (entry) => [showName(entry)]);
  for (const show of shows) {
    const entries = show.entries.sort((a, b) => (a.season ?? Infinity) - (b.season ?? Infinity)
      || (a.episode ?? Infinity) - (b.episode ?? Infinity) || collator.compare(a.rel, b.rel));
    const seasons = new Map();
    for (const entry of entries) {
      if (!seasons.has(entry.season)) seasons.set(entry.season, []);
      seasons.get(entry.season).push(entry);
    }
    show.seasons = seasons;
    show.artEntryId = (entries.find(({ art }) => art) || entries[0]).id;
  }
  return sortGroups(shows);
}

const videoCodecNames = { eac3: 'E-AC-3', ac3: 'AC-3', truehd: 'TrueHD', dts: 'DTS' };
export const movieCodec = (codec) => (Object.hasOwn(videoCodecNames, codec) && videoCodecNames[codec])
  || codec?.toUpperCase() || '';
export const movieCodecs = (entry) => [movieCodec(entry.vcodec), movieCodec(entry.acodec)].filter(Boolean).join(' · ');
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
  const hdr = /p10/i.test(pixel) || (/^(hevc|av1)$/i.test(vcodec) && (bits === 10 || /10(?:le|be)?$/i.test(pixel)));
  return [movieResolution(entry), hdr && 'HDR', channels > 2 && audioLayout(channels)].filter(Boolean);
}

export function booksOf(entries) {
  const books = new Map();
  for (const entry of entries) {
    const title = entry.album?.trim() || entry.title?.trim() || fileName(entry) || 'Unknown book';
    const author = entry.artist?.trim() || entry.album_artist?.trim() || '';
    const key = JSON.stringify(entry.album?.trim() ? [normalize(title), normalize(author)] : [entry.id]);
    if (!books.has(key)) books.set(key, { key, title, author, entries: [], duration: 0 });
    const book = books.get(key);
    book.entries.push(entry);
    book.narrator ||= entry.composer?.trim();
    book.duration += Number(entry.duration) || 0;
    book.error ||= entry.error;
    if (!book.artEntryId && (entry.art || entry.has_cover)) book.artEntryId = entry.id;
  }
  for (const book of books.values()) {
    book.entries.sort((a, b) => discNumber(a) - discNumber(b) || compareNumbers(a.track, b.track)
      || collator.compare(a.rel, b.rel));
  }
  return sortGroups([...books.values()]);
}
