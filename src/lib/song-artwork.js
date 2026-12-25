import { getJson } from './http.js';
import { songStarBlock } from './starred-songs.js';

const cache = new Map();
const MAX_ENTRIES = 64;

export function clearSongArtworkCache() {
  cache.clear();
}

const EDITION_BRACKET_RE = /[\[(](?:live\b|(?:\d{4}\s+)?remaster(?:ed)?\b|feat(?:uring)?\.?\s|ft\.?\s|with\s|radio\s+(?:edit|mix|version)\b|single\s+(?:edit|mix|version)\b|album\s+(?:edit|mix|version)\b|original\s+(?:mix|version)\b|extended\s+(?:mix|edit|version)\b|club\s+(?:mix|edit)\b|acoustic(?:\s+version)?\b|unplugged\b|deluxe\b|bonus\s+track\b|explicit\b|clean\b|mono\b|stereo\b|edit\b|version\b|from\s+["'\u201c\u2018]?|ost\b|\d{4}\s+(?:mix|edit|version|digital)\b)[^\])]*[\])]/gi;
const EDITION_DASH_RE = /\s+-\s+(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|radio\s+(?:edit|mix|version)|single\s+(?:edit|mix|version)|album\s+(?:edit|mix|version)|original\s+(?:mix|version)|extended\s+(?:mix|edit|version)|acoustic(?:\s+version)?|live(?:\s+at\s+.*)?|mono|stereo|edit|from\s+.*)$/i;

function clean(text) {
  return String(text || '')
    .replace(EDITION_BRACKET_RE, ' ')
    .replace(/[\[(]?\s*\b\d{2,3}\s*k(?:bps|bit\/s)\b\s*[\])]?/gi, ' ')
    .replace(EDITION_DASH_RE, '')
    .replace(/\s+(?:feat(?:uring)?|ft)\.?\s+.*$/i, '')
    .replace(/\s+/g, ' ').trim();
}

function tokens(text) {
  return String(text || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[&+]/g, ' and ')
    .replace(/['\u2018\u2019`]/g, '')
    .match(/[\p{L}\p{N}]+/gu) || [];
}

function stripLeadingThe(list) {
  return list.length > 1 && list[0] === 'the' ? list.slice(1) : list;
}

function sameTokens(a, b) {
  return a.length > 0 && a.length === b.length && a.every((word, index) => word === b[index]);
}

function prefixTokens(shorter, longer) {
  if (!shorter.length || longer.length <= shorter.length) return false;
  if (shorter.length === 1 && shorter[0].length < 4) return false;
  return shorter.every((word, index) => word === longer[index]);
}

function primaryArtist(text) {
  return String(text || '').split(/\s*(?:,|&|\band\b|\bx\b|\/|;|\bvs\.?\b)\s*/i)[0]?.trim() || '';
}

function matchScore(expected, candidate, { allowCollab = false } = {}) {
  if (typeof candidate !== 'string') return 0;
  const wanted = stripLeadingThe(tokens(clean(expected)));
  const actual = stripLeadingThe(tokens(clean(candidate)));
  if (!wanted.length || !actual.length) return 0;
  if (sameTokens(wanted, actual)) return 3;
  if (prefixTokens(wanted, actual) || prefixTokens(actual, wanted)) return 2;
  if (allowCollab) {
    const wantedPrimary = stripLeadingThe(tokens(clean(primaryArtist(expected))));
    const actualPrimary = stripLeadingThe(tokens(clean(primaryArtist(candidate))));
    if (sameTokens(wantedPrimary, actual) || sameTokens(wanted, actualPrimary)
      || sameTokens(wantedPrimary, actualPrimary)) return 2;
  }
  return 0;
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

function itunesCoverUrl(raw) {
  if (typeof raw !== 'string' || !/^https:\/\/(?:[a-z0-9-]+\.)+mzstatic\.com\//i.test(raw)
    || /[\s\\?#]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port) return null;
    if (!/\/100x100bb\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname)) return null;
    url.pathname = url.pathname.replace(/\/100x100bb\./i, '/600x600bb.');
    return url.href;
  } catch {
    return null;
  }
}

function deezerCoverUrl(raw) {
  if (typeof raw !== 'string' || !/^https:\/\/(?:[a-z0-9-]+\.)+(?:dzcdn\.net|deezer\.com)\//i.test(raw)
    || /[\s\\?#]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port) return null;
    if (!/\.(?:jpg|jpeg|png|webp)$/i.test(url.pathname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

function pickBestCover(entries, artist, song, extract) {
  let best = null;
  let bestScore = 0;
  for (const hit of entries) {
    const info = extract(hit);
    if (!info || !info.cover) continue;
    const forwardArtist = matchScore(artist, info.artist, { allowCollab: true });
    const forwardSong = matchScore(song, info.song);
    if (forwardArtist > 0 && forwardSong > 0) {
      const score = forwardArtist + forwardSong + 1;
      if (score > bestScore) {
        bestScore = score;
        best = info.cover;
        if (score >= 7) return best;
      }
      continue;
    }
    // Some stations announce "Song - Artist" instead of "Artist - Song".
    // Require exact matches when trying the swapped order to avoid false hits.
    if (bestScore === 0) {
      const swappedArtist = matchScore(song, info.artist);
      const swappedSong = matchScore(artist, info.song);
      if (swappedArtist === 3 && swappedSong === 3) {
        bestScore = 6;
        best = info.cover;
      }
    }
  }
  return best;
}

async function queryItunes(artist, song, { signal, getJsonImpl }) {
  const params = new URLSearchParams({ term: artist + ' ' + song, media: 'music', entity: 'song', limit: '10' });
  const url = 'https://itunes.apple.com/search?' + params;
  const data = await getJsonImpl('/api/v1/proxy?url=' + encodeURIComponent(url), {
    signal, timeoutMs: 8000, retries: 0, maxBytes: 256 * 1024,
  });
  signal?.throwIfAborted();
  const hits = Array.isArray(data?.results) ? data.results.slice(0, 10) : [];
  return pickBestCover(hits, artist, song, (hit) => ({
    artist: hit?.artistName,
    song: hit?.trackName,
    cover: itunesCoverUrl(hit?.artworkUrl100),
  }));
}

async function queryDeezer(artist, song, { signal, getJsonImpl }) {
  const params = new URLSearchParams({ q: artist + ' ' + song, limit: '10' });
  const url = 'https://api.deezer.com/search?' + params;
  const data = await getJsonImpl('/api/v1/proxy?url=' + encodeURIComponent(url), {
    signal, timeoutMs: 8000, retries: 0, maxBytes: 256 * 1024,
  });
  signal?.throwIfAborted();
  const hits = Array.isArray(data?.data) ? data.data.slice(0, 10) : [];
  return pickBestCover(hits, artist, song, (hit) => ({
    artist: hit?.artist?.name,
    song: hit?.title || hit?.title_short,
    cover: deezerCoverUrl(hit?.album?.cover_big)
      || deezerCoverUrl(hit?.album?.cover_xl)
      || deezerCoverUrl(hit?.album?.cover_medium),
  }));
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
  let cover = null;
  try {
    cover = await queryItunes(artist, song, { signal, getJsonImpl });
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) throw error;
  }
  if (!cover) {
    signal?.throwIfAborted();
    try {
      cover = await queryDeezer(artist, song, { signal, getJsonImpl });
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) throw error;
    }
  }
  signal?.throwIfAborted();
  cache.set(key, cover);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  return cover;
}
