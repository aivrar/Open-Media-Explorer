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
  const matches = pool.rows.filter(row => (!bands.size && !styles.size)
    || bands.has(row.artist) || row.genres.some(genre => styles.has(genre)));
  let timedCount = 0;
  let totalDuration = 0;
  for (const { entry } of matches) {
    const duration = seconds(entry);
    if (duration) timedCount++;
    totalDuration += duration;
  }
  return { matches, artists: bands, genres: styles, matchCount: matches.length, totalDuration, timedCount };
}

function shuffle(shuffled, rng) {
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function claimTrack(bucket, owners, fits) {
  // Search owners only when the bucket cannot claim a fresh track directly.
  // Moving a shared track credits this turn without undoing any earlier turn.
  const queue = [bucket];
  const via = new Map([[bucket, null]]);
  for (const candidate of queue) {
    while (candidate.next < candidate.rows.length) {
      const row = candidate.rows[candidate.next++];
      if (owners.has(row.entry.id) || !fits(row)) continue;
      owners.set(row.entry.id, candidate);
      let previous = via.get(candidate);
      while (previous) {
        owners.set(previous.id, previous.bucket);
        previous = via.get(previous.bucket);
      }
      return row;
    }
    for (const { entry: { id } } of candidate.rows) {
      const owner = owners.get(id);
      if (!owner || via.has(owner)) continue;
      via.set(owner, { id, bucket: candidate });
      queue.push(owner);
    }
  }
  return null;
}

function* balancedRows({ matches, artists, genres }, hours, rng, fits) {
  const bands = new Map(Array.from(artists, id => [id, []]));
  const styles = new Map(Array.from(genres, id => [id, []]));
  for (const row of matches) {
    if (hours && !seconds(row.entry)) continue;
    bands.get(row.artist)?.push(row);
    for (const genre of row.genres) styles.get(genre)?.push(row);
  }
  // Randomize who gets the first turn, then cycle in that order in both modes.
  let buckets = shuffle([...bands.values(), ...styles.values()].filter(rows => rows.length), rng)
    .map(rows => ({ rows: shuffle(rows, rng).reverse(), next: 0 }));
  const owners = new Map();
  while (buckets.length) {
    const remaining = [];
    for (const bucket of buckets) {
      const row = claimTrack(bucket, owners, fits);
      if (!row) continue;
      yield row;
      remaining.push(bucket);
    }
    buckets = remaining;
  }
}

function separateArtists(shuffled) {
  // Swap with the next different artist without rescanning a searched run.
  let next = 1;
  for (let i = 1; i < shuffled.length; i++) {
    if (shuffled[i].artist !== shuffled[i - 1].artist) continue;
    next = Math.max(next, i + 1);
    while (next < shuffled.length && shuffled[next].artist === shuffled[i].artist) next++;
    if (next === shuffled.length) {
      if (i === 1) return shuffled;
      // A single-artist tail can still fit into gaps earlier in the mix.
      const artist = shuffled[i].artist;
      const tail = shuffled.splice(i);
      const spaced = [];
      for (const row of shuffled) {
        if (tail.length && row.artist !== artist && spaced.at(-1)?.artist !== artist) spaced.push(tail.pop());
        spaced.push(row);
      }
      return spaced.concat(tail);
    }
    [shuffled[i], shuffled[next]] = [shuffled[next], shuffled[i]];
  }
  return shuffled;
}

export function pickSmartPlaylist(stats, { mode, targetCount, targetHours, rng = Math.random } = {}) {
  const hours = mode === 'hours';
  const { matches, artists, genres } = stats;
  const balanced = (artists?.size || 0) + (genres?.size || 0) > 1;
  const limit = Math.round(bounded(targetCount, 1, 500, 25));
  const target = bounded(targetHours, 0.25, 24, 2) * 3600;
  const rows = [];
  let duration = 0;
  const candidates = balanced
    ? balancedRows(stats, hours, rng, row => !hours || seconds(row.entry) <= 2 * (target - duration))
    : separateArtists(shuffle(hours ? matches.filter(row => seconds(row.entry)) : matches.slice(), rng));
  for (const row of candidates) {
    const after = duration + seconds(row.entry);
    if (hours && rows.length && after - target > target - duration) break;
    rows.push(row);
    duration = after;
    if (hours ? duration >= target : rows.length >= limit) break;
  }
  if (balanced && hours && !rows.length) {
    // Keep one timed track even when every choice would overshoot the target.
    let shortest;
    for (const row of matches) {
      const length = seconds(row.entry);
      if (length && (!shortest || length < seconds(shortest.entry))) shortest = row;
    }
    if (shortest) {
      rows.push(shortest);
      duration = seconds(shortest.entry);
    }
  }
  // Reorder only the chosen mix so artist spacing cannot change its shares.
  const picked = (balanced ? separateArtists(rows) : rows).map(row => row.entry);
  return { picked, duration };
}
