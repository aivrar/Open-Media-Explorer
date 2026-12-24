import { getJson } from './http.js';
import { songStarBlock } from './starred-songs.js';

const cache = new Map();
const MAX_ENTRIES = 64;

export function clearSongArtworkCache() {
  cache.clear();
}

function clean(text) {
  return text
    .replace(/[\[(](?:live\b|(?:\d{4}\s+)?remaster(?:ed)?\b|feat(?:uring)?\.?\s|ft\.?\s)[^\])]*[\])]/gi, ' ')
    .replace(/[\[(]?\s*\b\d{2,3}\s*k(?:bps|bit\/s)\b\s*[\])]?/gi, ' ')
    .replace(/\s+-\s+(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?$/i, '')
    .replace(/\s+(?:feat(?:uring)?|ft)\.?\s+.*$/i, '')
    .replace(/\s+/g, ' ').trim();
}

function tokens(text) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
}

export function parseRadioSongQuery(announced, stationTitle = '') {
  if (typeof announced !== 'string' || songStarBlock(announced, stationTitle)) return null;
  const parts = announced.trim().match(/^(.+?)(?:\s+-\s+|\s*[\u2013\u2014]\s*)(.+)$/);
  if (!parts) return null;
  const artist = clean(parts[1]);
  const song = clean(parts[2]);
  if (songStarBlock(artist, stationTitle) || songStarBlock(song, stationTitle)
    || /^(unknown( artist)?|various artists|n\/a)$/i.test(artist) || /^(unknown|untitled|n\/a)$/i.test(song)) return null;
  return { artist, song };
}

function matches(expected, candidate) {
  if (typeof candidate !== 'string') return false;
  const actual = tokens(clean(candidate));
  const wanted = tokens(expected);
  return wanted.length > 0 && wanted.length === actual.length && wanted.every((word, index) => word === actual[index]);
}

function coverUrl(raw) {
  if (typeof raw !== 'string' || !/^https:\/\/(?:[a-z0-9-]+\.)+mzstatic\.com\//i.test(raw)
    || /[\s\\?#]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (!/\/100x100bb\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname)) return null;
    url.pathname = url.pathname.replace(/\/100x100bb\./i, '/600x600bb.');
    return url.href;
  } catch {
    return null;
  }
}

export async function fetchRadioSongArtwork(query, { signal, getJsonImpl = getJson } = {}) {
  if (!query?.artist || !query.song) return null;
  signal?.throwIfAborted();
  const { artist, song } = query;
  const key = JSON.stringify([artist, song]).toLowerCase();
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const params = new URLSearchParams({ term: artist + ' ' + song, media: 'music', entity: 'song', limit: '6' });
  const url = 'https://itunes.apple.com/search?' + params;
  const data = await getJsonImpl('/api/v1/proxy?url=' + encodeURIComponent(url), {
    signal, timeoutMs: 8000, retries: 0, maxBytes: 256 * 1024,
  });
  signal?.throwIfAborted();
  let cover = null;
  for (const hit of Array.isArray(data?.results) ? data.results.slice(0, 6) : []) {
    if (!matches(artist, hit?.artistName) || !matches(song, hit.trackName)) continue;
    cover = coverUrl(hit.artworkUrl100);
    if (cover) break;
  }
  cache.set(key, cover);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  return cover;
}
