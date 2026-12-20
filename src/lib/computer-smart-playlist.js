import { isAudioSnippet, isAudiobook, musicGenreNames, normalizeCatalogKey } from './computer-catalog.js';

const key = value => normalizeCatalogKey(value.trim());
const seconds = entry => Number.isFinite(entry.duration) && entry.duration > 0 ? entry.duration : 0;
const bounded = (value, min, max, fallback) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

function count(map, name) {
  const id = key(name);
  if (!map.has(id)) map.set(id, { key: id, name, count: 0 });
  map.get(id).count++;
  return id;
}

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function alphabetical(map) {
  return [...map.values()].sort((a, b) => names.compare(a.name, b.name) || a.name.localeCompare(b.name));
}

// Build facets only when the source, type or favorites change. Selecting one
// band keeps the other bands available for a multi-select.
export function smartPlaylistPool(items, favorites = new Set(), {
  mediaType = 'music', favoritesOnly, excludeIds, offline, missingFiles,
} = {}) {
  const artists = new Map();
  const genres = new Map();
  const rows = [];
  const seen = new Set();
  for (const entry of items) {
    if (!entry?.id || entry.error || entry.missing || entry.offline || entry.ephemeral || isAudioSnippet(entry)
        || seen.has(entry.id) || excludeIds?.has(entry.id) || missingFiles?.has(entry.id) || offline?.(entry)) continue;
    if (entry.kind !== 'audio' && entry.kind !== 'video') continue;
    const type = entry.kind === 'video' ? 'videos' : isAudiobook(entry) ? 'audiobooks' : 'music';
    if (mediaType !== 'all' && type !== mediaType) continue;
    if (favoritesOnly && !favorites.has(entry.id) && !favorites.has('computer:' + entry.id)) continue;
    seen.add(entry.id);
    const artist = entry.artist?.trim() || entry.author?.trim() || entry.album_artist?.trim() || 'Unknown';
    rows.push({
      entry, artist: count(artists, artist),
      genres: Array.from(musicGenreNames(entry), name => count(genres, name)),
    });
  }
  return { rows, artists: alphabetical(artists), genres: alphabetical(genres) };
}

export function smartPlaylistMatches(pool, { artists = [], genres = [] } = {}) {
  const bands = new Set(Array.from(artists, key));
  const styles = new Set(Array.from(genres, key));
  const matches = pool.rows.filter(row => (!bands.size || bands.has(row.artist))
    && (!styles.size || row.genres.some(genre => styles.has(genre))));
  let timedCount = 0;
  let totalDuration = 0;
  for (const { entry } of matches) {
    const duration = seconds(entry);
    if (duration) timedCount++;
    totalDuration += duration;
  }
  return { matches, matchCount: matches.length, totalDuration, timedCount };
}

export function pickSmartPlaylist({ matches }, { mode, targetCount, targetHours, rng = Math.random } = {}) {
  const hours = mode === 'hours';
  const shuffled = hours ? matches.filter(row => seconds(row.entry) > 0) : matches.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Swap with the next different artist. Skip the final single-artist
  // tail once found, and never rescan an already searched run.
  let next = 1;
  for (let i = 1; i < shuffled.length; i++) {
    if (shuffled[i].artist !== shuffled[i - 1].artist) continue;
    next = Math.max(next, i + 1);
    while (next < shuffled.length && shuffled[next].artist === shuffled[i].artist) next++;
    if (next === shuffled.length) break;
    [shuffled[i], shuffled[next]] = [shuffled[next], shuffled[i]];
  }
  const limit = Math.round(bounded(targetCount, 1, 500, 25));
  const target = bounded(targetHours, 0.25, 24, 2) * 3600;
  const picked = [];
  let duration = 0;
  for (const { entry } of shuffled) {
    const after = duration + seconds(entry);
    if (hours && picked.length && after - target > target - duration) break;
    picked.push(entry);
    duration = after;
    if (hours ? duration >= target : picked.length >= limit) break;
  }
  return { picked, duration };
}
