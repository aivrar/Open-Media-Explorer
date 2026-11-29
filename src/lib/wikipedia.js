/**
 * Plain-text Wikipedia summary lookup for the Now Playing tab.
 *
 * Uses the MediaWiki Action API through the app's allowlisted proxy to fetch
 * a bounded plain-text intro extract (no HTML, images, or embeds), checks
 * title relevance so unrelated articles are skipped, and keeps a small
 * in-memory cache so revisiting a track or artist makes no extra request.
 */

import { getJson } from './http.js';
import { isComputerItem } from './item-model.js';
import { songStarBlock } from './starred-songs.js';

const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php';
const MAX_CACHE_ENTRIES = 64;
const MIN_EXTRACT_CHARS = 40;
const MAX_EXTRACT_CHARS = 1600;

const GENERIC_NAMES = new Set([
  'various artists', 'unknown', 'unknown artist', 'unknown album', 'untitled', 'artist', 'none', 'n/a',
]);

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'and', 'in', 'on', 'for', 'to', 'at', 'by', 'with', 'from',
  'fm', 'am', 'tv', 'hd', 'sd', 'uhd', '4k', 'radio', 'stream', 'live', 'online', 'channel',
  'music', 'audio', 'video', 'film', 'movie', 'television', 'series', 'podcast', 'network', 'station',
]);

const cache = new Map();

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function significantTokens(value) {
  return normalizeText(value)
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function cleanSubjectName(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s*[\[(][^\]()]{1,48}(?:kbps|mp3|aac|flac|ogg|opus|hls|1080p|720p|480p|2160p|4k|hd|sd|live|eu|us|uk|remaster|explicit)[^\]()]*[\])]/gi, '')
    .replace(/\s*\(\d{4}\)\s*$/g, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function isUsableSubject(text) {
  const cleaned = cleanSubjectName(text);
  if (cleaned.length < 2) return false;
  if (GENERIC_NAMES.has(cleaned.toLowerCase())) return false;
  return /[A-Za-z0-9]/.test(cleaned);
}

/** Decide what Wikipedia topic (if any) to look up for the playing item. */
export function wikipediaQueryFor(item, nowPlaying = null, shown = item) {
  if (!item || typeof item !== 'object') return null;

  if (isComputerItem(item)) {
    const comp = item._extra?.computer || {};
    if (item.type === 'video') {
      const show = cleanSubjectName(comp.show || '');
      if (show && isUsableSubject(show)) {
        return { query: `${show} television series`, subject: show, cacheKey: `tv:${normalizeText(show)}` };
      }
      const title = cleanSubjectName(item.title || '');
      if (isUsableSubject(title)) {
        return { query: `${title} film`, subject: title, cacheKey: `film:${normalizeText(title)}` };
      }
      return null;
    }
    const artist = cleanSubjectName(comp.artist || '');
    if (isUsableSubject(artist)) {
      return { query: artist, subject: artist, cacheKey: `music:${normalizeText(artist)}` };
    }
    const album = cleanSubjectName(comp.album || '');
    if (isUsableSubject(album)) {
      return { query: album, subject: album, cacheKey: `album:${normalizeText(album)}` };
    }
    const title = cleanSubjectName(item.title || '');
    return isUsableSubject(title)
      ? { query: title, subject: title, cacheKey: `title:${normalizeText(title)}` }
      : null;
  }

  // Live radio announcing "Artist - Song": look up the performing artist first.
  const announced = nowPlaying?.itemId === item.id && typeof nowPlaying?.title === 'string'
    ? nowPlaying.title.trim() : '';
  if (announced && !songStarBlock(announced, shown?.title || item.title || '')) {
    const parts = announced.split(/\s+[-\u2013\u2014]\s+/);
    if (parts.length >= 2) {
      const artist = cleanSubjectName(parts[0]);
      if (isUsableSubject(artist)) {
        return { query: artist, subject: artist, cacheKey: `artist:${normalizeText(artist)}` };
      }
    }
  }

  const name = cleanSubjectName(item.title || '');
  if (!isUsableSubject(name)) return null;
  if (item.type === 'tv') {
    return { query: name, subject: name, cacheKey: `channel:${normalizeText(name)}` };
  }
  return { query: name, subject: name, cacheKey: `item:${normalizeText(name)}` };
}

/** Check whether a candidate Wikipedia article title matches the requested subject. */
export function isRelevantWikipediaTitle(subject, pageTitle) {
  const normSubject = normalizeText(subject);
  const normTitle = normalizeText(pageTitle);
  if (!normSubject || !normTitle) return false;
  if (normTitle === normSubject) return true;
  if (normTitle.startsWith(`${normSubject} `) || normSubject.startsWith(`${normTitle} `)) {
    const titleTokens = significantTokens(pageTitle);
    const subjectTokens = significantTokens(subject);
    if (titleTokens.length > 0 && titleTokens.every((token) => subjectTokens.includes(token))) return true;
  }
  const subjectTokens = significantTokens(subject);
  const titleTokens = new Set(significantTokens(pageTitle));
  if (!subjectTokens.length || !titleTokens.size) return false;
  const matched = subjectTokens.filter((token) => titleTokens.has(token)).length;
  if (subjectTokens.length <= 2) return matched === subjectTokens.length;
  return matched >= Math.ceil(subjectTokens.length * 0.6);
}

export function pickWikipediaPage(pages, subject) {
  if (!pages || typeof pages !== 'object') return null;
  const ordered = Object.values(pages)
    .filter((page) => page && typeof page === 'object')
    .sort((a, b) => (Number(a.index) || 999) - (Number(b.index) || 999));

  for (const page of ordered) {
    if (page.pageprops && Object.hasOwn(page.pageprops, 'disambiguation')) continue;
    const title = typeof page.title === 'string' ? page.title.trim() : '';
    const rawExtract = typeof page.extract === 'string' ? page.extract.trim() : '';
    if (!title || rawExtract.length < MIN_EXTRACT_CHARS) continue;
    if (!isRelevantWikipediaTitle(subject, title)) continue;
    const paragraphs = rawExtract
      .split(/\n+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!paragraphs.length) continue;
    const url = typeof page.fullurl === 'string' && page.fullurl.startsWith('https://en.wikipedia.org/')
      ? page.fullurl : '';
    return { title, paragraphs, extract: paragraphs.join('\n\n'), url };
  }
  return null;
}

function rememberCache(key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }
}

export function clearWikipediaCache() {
  cache.clear();
}

export async function fetchWikipediaSummary(spec, { signal, getJsonImpl = getJson } = {}) {
  if (!spec?.query || !spec?.subject) return null;
  const key = spec.cacheKey || normalizeText(spec.query);
  if (cache.has(key)) {
    const cached = cache.get(key);
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: spec.query,
    gsrlimit: '3',
    prop: 'extracts|pageprops|info',
    exintro: '1',
    explaintext: '1',
    exchars: String(MAX_EXTRACT_CHARS),
    inprop: 'url',
    redirects: '1',
    format: 'json',
  });
  const url = `${WIKIPEDIA_API}?${params.toString()}`;
  const data = await getJsonImpl(url, { signal, timeoutMs: 8_000, retries: 0 });
  if (signal?.aborted) return null;
  const picked = pickWikipediaPage(data?.query?.pages, spec.subject);
  rememberCache(key, picked);
  return picked;
}
