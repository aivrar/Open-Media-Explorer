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

/** The plain-text summary of one API page, or null when it has no usable intro. */
function summaryOfPage(page, minChars) {
  const title = typeof page.title === 'string' ? page.title.trim() : '';
  const rawExtract = typeof page.extract === 'string' ? page.extract.trim() : '';
  if (!title || rawExtract.length < minChars) return null;
  const paragraphs = rawExtract
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 6);
  if (!paragraphs.length) return null;
  const url = typeof page.fullurl === 'string' && page.fullurl.startsWith(WIKIPEDIA_ARTICLE_BASE)
    ? page.fullurl : '';
  return { title, paragraphs, extract: paragraphs.join('\n\n'), url };
}

export function pickWikipediaPage(pages, subject) {
  if (!pages || typeof pages !== 'object') return null;
  const ordered = Object.values(pages)
    .filter((page) => page && typeof page === 'object')
    .sort((a, b) => (Number(a.index) || 999) - (Number(b.index) || 999));

  for (const page of ordered) {
    if (page.pageprops && Object.hasOwn(page.pageprops, 'disambiguation')) continue;
    const title = typeof page.title === 'string' ? page.title.trim() : '';
    if (!title || !isRelevantWikipediaTitle(subject, title)) continue;
    const summary = summaryOfPage(page, MIN_EXTRACT_CHARS);
    if (summary) return summary;
  }
  return null;
}

/**
 * The page for an exact title the user chose. No relevance check (they picked
 * it), but a missing or invalid page, or one with no intro text, gives null.
 */
export function pickExactWikipediaPage(pages) {
  if (!pages || typeof pages !== 'object') return null;
  for (const page of Object.values(pages)) {
    if (!page || typeof page !== 'object') continue;
    if (page.missing !== undefined || page.invalid !== undefined) continue;
    if (Number(page.pageid) < 0 || page.pageid === undefined) continue;
    const summary = summaryOfPage(page, 1);
    if (summary) return summary;
  }
  return null;
}

/* ---------------- A chosen article: links and titles ---------------- */

// Only the host the backend proxy allows (worldmedia_server.py ALLOWED_HOSTS);
// the mobile site is the same wiki, so its links are accepted too.
const WIKIPEDIA_ARTICLE_BASE = 'https://en.wikipedia.org/wiki/';
const WIKIPEDIA_HOSTS = new Set(['en.wikipedia.org', 'en.m.wikipedia.org']);
const MAX_TARGET_INPUT_CHARS = 2048;
const MAX_TITLE_BYTES = 255; // MediaWiki's own limit
const CONTROL_CHARS = /[\x00-\x1f\x7f-\x9f]/;
// Characters MediaWiki never allows in a title (a URL's own #section was
// already split off into url.hash before canonicalTitle sees the title).
const FORBIDDEN_TITLE_CHARS = /[<>[\]{}|#]/;
// Namespaces that are not encyclopedia articles (and their talk pages).
const NON_ARTICLE_NAMESPACES = new Set([
  'talk', 'user', 'user talk', 'wikipedia', 'wikipedia talk', 'wp', 'wt', 'project', 'project talk',
  'file', 'file talk', 'image', 'image talk', 'media', 'mediawiki', 'mediawiki talk', 'template', 'template talk',
  'help', 'help talk', 'category', 'category talk', 'portal', 'portal talk', 'draft', 'draft talk',
  'timedtext', 'timedtext talk', 'module', 'module talk', 'special', 'book', 'book talk',
  'education program', 'education program talk', 'gadget', 'gadget talk', 'gadget definition',
  'gadget definition talk', 'topic', 'mos', 'h', 't', 'cat', 'u', 'ut',
]);

export const WIKIPEDIA_TARGET_ERRORS = Object.freeze({
  empty: 'Paste a Wikipedia article link or type the exact article title.',
  tooLong: 'That is too long for a Wikipedia article title.',
  host: 'Only English Wikipedia article links (en.wikipedia.org) can be used.',
  notArticle: 'That link is not a Wikipedia article.',
  badTitle: 'That is not a valid Wikipedia article title.',
});

function canonicalTitle(raw) {
  if (typeof raw !== 'string') return { error: 'badTitle' };
  if (CONTROL_CHARS.test(raw) || raw.includes('\uFFFD')) return { error: 'badTitle' };
  let title = raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'notArticle' };
  if (FORBIDDEN_TITLE_CHARS.test(title) || /%[0-9a-f]{2}/i.test(title) || /~{3}/.test(title)) {
    return { error: 'badTitle' };
  }
  if (new TextEncoder().encode(title).byteLength > MAX_TITLE_BYTES) return { error: 'tooLong' };
  if (title === '.' || title === '..' || title.startsWith('./') || title.startsWith('../')
    || title.includes('/./') || title.includes('/../') || title.endsWith('/.') || title.endsWith('/..')
    || title.startsWith('/') || title.endsWith('/') || title.startsWith(':')) {
    return { error: 'badTitle' };
  }
  const colon = title.indexOf(':');
  if (colon > 0 && NON_ARTICLE_NAMESPACES.has(title.slice(0, colon).trim().toLowerCase())) {
    return { error: 'notArticle' };
  }
  // English Wikipedia ignores the case of a title's first letter.
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title };
}

/** The canonical https://en.wikipedia.org/wiki/... link for a title. */
export function wikipediaArticleUrl(title) {
  return WIKIPEDIA_ARTICLE_BASE + encodeURIComponent(String(title).replace(/ /g, '_'))
    .replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',');
}

function titleFromUrl(text) {
  let url;
  try {
    url = new URL(/^\/\//.test(text) ? `https:${text}` : /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch (_) {
    return { error: 'notArticle' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'host' };
  if (!WIKIPEDIA_HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password || url.port) {
    return { error: 'host' };
  }
  let raw = null;
  if (url.pathname.startsWith('/wiki/')) {
    raw = url.pathname.slice('/wiki/'.length);
    try { raw = decodeURIComponent(raw); } catch (_) { return { error: 'badTitle' }; }
  } else if (url.pathname === '/w/index.php' || url.pathname === '/') {
    raw = url.searchParams.get('title');
  }
  if (raw === null || !raw.trim()) return { error: 'notArticle' };
  return canonicalTitle(raw);
}

/**
 * Check what the user pasted: an English Wikipedia article link (desktop or
 * mobile, http or https, /wiki/Title or ?title=Title, any #section) or an
 * exact article title. Returns { target: { title, url } } or { error } with a
 * plain message; nothing else (other hosts, javascript:, data:) is accepted.
 */
export function checkWikipediaTarget(input) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) return { target: null, error: WIKIPEDIA_TARGET_ERRORS.empty };
  if (text.length > MAX_TARGET_INPUT_CHARS) return { target: null, error: WIKIPEDIA_TARGET_ERRORS.tooLong };
  if (CONTROL_CHARS.test(text)) return { target: null, error: WIKIPEDIA_TARGET_ERRORS.badTitle };
  const looksLikeUrl = /^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|www\.|(?:[a-z0-9-]+\.)*wikipedia\.org(?:[/?#]|$))/i.test(text)
    || /^(?:javascript|data|vbscript|file|blob|about|mailto):/i.test(text);
  const result = looksLikeUrl ? titleFromUrl(text) : canonicalTitle(text);
  if (result.error) return { target: null, error: WIKIPEDIA_TARGET_ERRORS[result.error] };
  return { target: { title: result.title, url: wikipediaArticleUrl(result.title) }, error: '' };
}

/** { title, url } for a valid link or title, otherwise null. */
export function parseWikipediaTarget(input) {
  return checkWikipediaTarget(input).target;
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

/**
 * The summary for `spec` ({ query, subject, cacheKey } from wikipediaQueryFor).
 * With `spec.overrideTitle` (an article the user chose) that exact page is
 * fetched with titles= instead of a search, under its own cache key, so
 * switching between the automatic and the chosen article never shows a stale
 * entry. A chosen title that does not exist gives null and is not cached.
 */
export async function fetchWikipediaSummary(spec, { signal, getJsonImpl = getJson } = {}) {
  const overrideTitle = typeof spec?.overrideTitle === 'string' ? spec.overrideTitle.trim() : '';
  if (overrideTitle) return fetchExactWikipediaSummary(overrideTitle, { signal, getJsonImpl });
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

async function fetchExactWikipediaSummary(rawTitle, { signal, getJsonImpl }) {
  const title = parseWikipediaTarget(rawTitle)?.title;
  if (!title) return null;
  const key = `exact:${title}`;
  if (cache.has(key)) {
    const cached = cache.get(key);
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const params = new URLSearchParams({
    action: 'query',
    titles: title,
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
  const picked = pickExactWikipediaPage(data?.query?.pages);
  // A missing article is asked again next time (it may be created or the
  // title fixed); a found one is cached like any other entry.
  if (picked) rememberCache(key, picked);
  return picked;
}
