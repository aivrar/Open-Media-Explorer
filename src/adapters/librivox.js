/**
 * LibriVox adapter.
 * API: https://librivox.org/api/feed/audiobooks
 */

import { getJson, getText } from '../lib/http.js';
import { makeItem, prefixId, filenameFromUrl, safeExternalUrl } from '../lib/item-model.js';

import { partDuration } from '../lib/media-parts.js';

export const id = 'librivox';
export const displayName = 'LibriVox';
export const itemTypes = ['audio'];

const BASE = 'https://librivox.org/api/feed/audiobooks';
const RSS_CACHE_MAX = 128;
const rssCache = new Map();

function raceSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(
      typeof DOMException === 'function'
        ? new DOMException('Aborted', 'AbortError')
        : Object.assign(new Error('Aborted'), { name: 'AbortError' }),
    );
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(
      typeof DOMException === 'function'
        ? new DOMException('Aborted', 'AbortError')
        : Object.assign(new Error('Aborted'), { name: 'AbortError' }),
    );
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((val) => {
      signal.removeEventListener('abort', onAbort);
      resolve(val);
    }, (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
  });
}

function languageCode(langName) {
  const map = {
    'english': 'en', 'german': 'de', 'french': 'fr', 'spanish': 'es', 'italian': 'it',
    'russian': 'ru', 'portuguese': 'pt', 'japanese': 'ja', 'chinese': 'zh', 'dutch': 'nl',
    'swedish': 'sv', 'finnish': 'fi', 'polish': 'pl', 'arabic': 'ar', 'hindi': 'hi',
    'czech': 'cs', 'greek': 'el', 'hebrew': 'he', 'korean': 'ko', 'norwegian': 'no',
  };
  return map[(langName || '').toLowerCase()] || '';
}

function toItem(book) {
  if (!book || !book.id) return null;
  return makeItem({
    id: prefixId(id, book.id),
    title: book.title || 'Untitled',
    description: (book.description || '').replace(/<[^>]+>/g, '').trim(),
    source: id,
    type: 'audio',
    stream_url: '', // resolved lazily via RSS
    stream_kind: 'audio',
    delivery: 'on-demand',
    download_url: typeof book.url_zip_file === 'string' ? book.url_zip_file : '',
    download_name: book.url_zip_file ? filenameFromUrl(book.url_zip_file, `${book.title || 'LibriVox audiobook'}.zip`) : '',
    capture_headers: {},
    // LibriVox returns these only when the catalog request includes
    // `coverart=1`. Prefer the small card-sized asset and keep the full cover
    // as a fallback. This avoids one RSS roundtrip per visible audiobook.
    thumbnail: book.coverart_thumbnail || book.coverart_jpg || '',
    year: book.copyright_year ? parseInt(book.copyright_year, 10) || null : null,
    country: '',
    language: languageCode(book.language || ''),
    tags: (book.genres || []).map((g) => g.name || g).slice(0, 8),
    license: 'Public Domain',
    source_url: book.url_librivox || `https://librivox.org/`,
    _extra: { rssUrl: book.url_rss, zipUrl: book.url_zip_file, needsResolve: true },
  });
}

async function fetchRss(url, opts = {}) {
  if (!url) return '';
  if (rssCache.has(url)) {
    const existing = rssCache.get(url);
    rssCache.delete(url);
    rssCache.set(url, existing);
    return raceSignal(existing, opts.signal);
  }
  const request = getText(url, { timeoutMs: opts.timeoutMs }).catch((err) => {
    rssCache.delete(url);
    throw err;
  });
  rssCache.set(url, request);
  while (rssCache.size > RSS_CACHE_MAX) {
    rssCache.delete(rssCache.keys().next().value);
  }
  return raceSignal(request, opts.signal);
}

// Audio the embedded browser plays, besides MP3.
const OTHER_AUDIO_FILE = /\.(?:m4a|m4b|aac|ogg|oga|opus|flac|wav)(?:[?#]|$)/i;

function xmlText(value) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (match, cdata, entity) => {
      if (cdata !== undefined) return cdata;
      if (!entity.startsWith('#')) return entities[entity] ?? match;
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }).trim();
}

function audioEnclosure(xml) {
  let fallback = '';
  for (const [tag] of xml.matchAll(/<enclosure\b[^>]*>/gi)) {
    const rawUrl = tag.match(/\burl\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    const type = tag.match(/\btype\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    const url = safeExternalUrl(xmlText(rawUrl));
    if (!url) continue;
    if (/\.mp3(?:[?#]|$)/i.test(url)) return url;
    if (!fallback && (/^audio\//i.test(type) || OTHER_AUDIO_FILE.test(url))) fallback = url;
  }
  return fallback;
}

export function buildParts(xml) {
  const parts = [];
  for (const [, section] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)) {
    const url = audioEnclosure(section);
    if (!url) continue;
    const title = xmlText(section.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '');
    const duration = section.match(/<(?:[\w-]+:)?duration\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?duration\s*>/i)?.[1];
    parts.push({
      key: url, url, title: title || 'Chapter ' + (parts.length + 1),
      duration: partDuration(xmlText(duration || '')), downloadName: filenameFromUrl(url, 'chapter.mp3'),
    });
  }
  return parts;
}

export async function resolveParts(item) {
  return buildParts(await fetchRss(item?._extra?.rssUrl));
}

function findArtwork(xml) {
  const img = xml.match(/<itunes:image[^>]+href=["']([^"']+)["']/i)
    || xml.match(/<image>[\s\S]*?<url>([^<]+)<\/url>/i);
  return img ? img[1] : '';
}

/**
 * Lightweight artwork resolver for visible cards. It reads the RSS feed once
 * and extracts only cover art, leaving stream resolution for play time.
 */
export async function resolveArtwork(item) {
  if (!item || item.thumbnail || !item._extra?.rssUrl) return item;
  const xml = await fetchRss(item._extra.rssUrl);
  const img = findArtwork(xml);
  if (img && !item.thumbnail) item.thumbnail = img;
  return item;
}

/** Resolve the first playable chapter and the existing download target. */
export async function resolveStream(item, opts = {}) {
  if (!item?._extra?.needsResolve || !item._extra.rssUrl) return item;
  const xml = await fetchRss(item._extra.rssUrl, opts);
  const audio = buildParts(xml)[0]?.url || audioEnclosure(xml)
    || safeExternalUrl(xml.match(/(https?:\/\/[^"'<>\s]+\.mp3)/i)?.[1]);
  if (audio) {
    item.stream_url = audio;
    if (!item.download_url) {
      item.download_url = audio;
      item.download_name = filenameFromUrl(audio, (item.title || 'LibriVox audio') + '.mp3');
    }
    item._extra.needsResolve = false;
  }
  const img = findArtwork(xml);
  if (img && !item.thumbnail) item.thumbnail = img;
  return item;
}

export async function search(query, opts = {}) {
  const limit = Math.min(opts.limit || 20, 50);
  const offset = opts.offset || 0;
  const params = new URLSearchParams({
    format: 'json',
    extended: '1',
    coverart: '1',
    limit: String(limit),
    offset: String(offset),
  });
  if (query) params.set('title', query);
  const url = `${BASE}?${params.toString()}`;
  const data = await getJson(url, { signal: opts.signal, timeoutMs: opts.timeoutMs });
  if (!data || typeof data !== 'object' || !Array.isArray(data.books)) {
    throw new TypeError('LibriVox returned an invalid search response');
  }
  const books = data.books;
  return books.map(toItem).filter(Boolean);
}

export async function browse(opts = {}) {
  return search('', opts);
}

export async function browsePage(opts = {}) {
  const limit = Math.min(opts.limit || 20, 50);
  const offset = Number(opts.cursor?.offset ?? opts.offset ?? 0);
  // Browsing leaves out `extended=1`: LibriVox then answers about three times
  // sooner with a quarter of the data (measured 2026-11-21: 0.4 s and 47 KB
  // against 1.1 s and 171 KB for 30 books). The only thing lost is the genre
  // tags, which a search still gets.
  const params = new URLSearchParams({
    format: 'json',
    coverart: '1',
    limit: String(limit),
    offset: String(offset),
  });
  const data = await getJson(`${BASE}?${params.toString()}`, {
    signal: opts.signal,
    timeoutMs: opts.timeoutMs,
  });
  if (!data || typeof data !== 'object' || !Array.isArray(data.books)) {
    throw new TypeError('LibriVox returned an invalid browse response');
  }
  const books = data.books;
  return {
    items: books.map(toItem).filter(Boolean),
    cursor: { offset: offset + books.length },
    exhausted: books.length < limit,
  };
}

export async function random(opts = {}) {
  // No native random endpoint — pull a random page.
  const page = Math.floor(Math.random() * 50);
  return search('', { ...opts, offset: page * (opts.limit || 12) });
}
