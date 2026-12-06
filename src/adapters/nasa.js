/**
 * NASA Image & Video Library adapter.
 * API: https://images-api.nasa.gov
 */

import { getJson } from '../lib/http.js';
import { makeItem, prefixId, filenameFromUrl } from '../lib/item-model.js';

export const id = 'nasa';
export const displayName = 'NASA';
export const itemTypes = ['video', 'audio'];

const BASE = 'https://images-api.nasa.gov';
// The search API serves no result past the 10,000th and no page past 100.
const MAX_REACHABLE_RESULTS = 10_000;
const MAX_BROWSE_PAGE = 100;

function toItem(entry) {
  const data = entry?.data?.[0];
  if (!data || !data.nasa_id) return null;
  const links = entry.links || [];
  const thumb = (links.find((l) => l.render === 'image' || /\.jpg$|\.png$|\.jpeg$/i.test(l.href || '')) || {}).href || '';
  const isVideo = data.media_type === 'video';
  return makeItem({
    id: prefixId(id, data.nasa_id),
    title: data.title || 'NASA media',
    description: data.description || data.description_508 || '',
    source: id,
    type: isVideo ? 'video' : 'audio',
    stream_url: '', // resolved lazily via entry.href manifest
    stream_kind: isVideo ? 'video' : 'audio',
    delivery: 'on-demand',
    download_url: '',
    download_name: '',
    capture_headers: {},
    thumbnail: thumb,
    year: data.date_created ? parseInt(String(data.date_created).slice(0, 4), 10) || null : null,
    country: 'US',
    language: 'en',
    tags: Array.isArray(data.keywords) ? data.keywords.slice(0, 12) : [],
    license: 'Public Domain (NASA)',
    source_url: `https://images.nasa.gov/details/${encodeURIComponent(data.nasa_id)}`,
    _extra: { manifestUrl: entry.href, mediaType: data.media_type, needsResolve: true },
  });
}

const VIDEO_RANK = ['mp4', 'webm', 'mov'];
const AUDIO_RANK = ['mp3', 'm4a', 'wav', 'oga', 'ogg'];

function urlExtension(rawUrl) {
  const clean = String(rawUrl || '').split('?')[0].split('#')[0];
  const slash = clean.lastIndexOf('/');
  const leaf = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = leaf.lastIndexOf('.');
  return dot < 0 ? '' : leaf.slice(dot + 1).toLowerCase();
}

function pickBest(urls, isVideo, videoExtensions = VIDEO_RANK) {
  if (!urls || urls.length === 0) return null;
  const ranks = isVideo ? videoExtensions : AUDIO_RANK;
  const playable = urls.filter((u) => ranks.includes(urlExtension(u)));
  if (playable.length === 0) return null;
  playable.sort((a, b) => {
    // Prefer "orig" or highest-quality match first
    const ai = ranks.indexOf(urlExtension(a));
    const bi = ranks.indexOf(urlExtension(b));
    if (ai !== bi) return ai - bi;
    // Larger size hint in filename ("orig", "large") preferred
    const score = (s) => /orig|large|hd|1080|720/i.test(s) ? -1 : 0;
    return score(a) - score(b);
  });
  return playable[0];
}

/**
 * Lazy resolver: spec 3.2.4 calls for resolution on item-click,
 * away from the initial search loop to save bandwidth. Exported so the player
 * can call it just before play.
 */
export async function resolveStream(item, opts = {}) {
  if (!item?._extra?.needsResolve || !item._extra.manifestUrl) return item;
  const files = await getJson(item._extra.manifestUrl, { signal: opts.signal, timeoutMs: opts.timeoutMs });
  if (Array.isArray(files)) {
    const best = pickBest(files, item.type === 'video', opts.videoExtensions);
    if (best) {
      item.stream_url = best.startsWith('http://') ? best.replace('http://', 'https://') : best;
      item.download_url = item.stream_url;
      item.download_name = filenameFromUrl(item.download_url, `${item.title || 'NASA media'}.${item.type === 'video' ? 'mp4' : 'mp3'}`);
      item._extra.needsResolve = false;
    }
  }
  return item;
}

async function searchPage(query, opts = {}) {
  const pageSize = Math.min(opts.limit || 20, 100);
  const page = opts.page || Math.floor((opts.offset || 0) / pageSize) + 1;
  const params = new URLSearchParams({
    media_type: opts.type === 'video' ? 'video' : 'video,audio',
    page: String(page),
    page_size: String(pageSize),
  });
  if (query) params.set('q', query);
  else params.set('q', 'apollo'); // browse fallback
  const url = `${BASE}/search?${params.toString()}`;
  const data = await getJson(url, { signal: opts.signal, timeoutMs: opts.timeoutMs });
  if (!data || typeof data !== 'object' || !Array.isArray(data?.collection?.items)) {
    throw new TypeError('NASA returned an invalid search response');
  }
  const rawItems = data.collection.items;
  const total = Number(data?.collection?.metadata?.total_hits || 0);
  return {
    items: rawItems.map(toItem).filter(Boolean),
    rawCount: rawItems.length,
    total,
    page,
    pageSize,
  };
}

export async function search(query, opts = {}) {
  return (await searchPage(query, opts)).items;
}

export async function browse(opts = {}) {
  // Pick a topical seed each call so browse feels alive.
  const seeds = ['apollo', 'mars', 'hubble', 'ISS', 'shuttle', 'voyager', 'orion', 'jupiter', 'saturn', 'lunar'];
  const seed = opts.seed || seeds[Math.floor(Math.random() * seeds.length)];
  return search(seed, opts);
}

export async function browsePage(opts = {}) {
  const seeds = ['apollo', 'mars', 'hubble', 'ISS', 'shuttle', 'voyager', 'orion', 'jupiter', 'saturn', 'lunar'];
  const cursor = opts.cursor || {};
  const seed = cursor.seed || opts.seed || seeds[Math.floor(Math.random() * seeds.length)];
  const pageNumber = Number(cursor.page || 1);
  const result = await searchPage(seed, { ...opts, page: pageNumber });
  const start = (pageNumber - 1) * result.pageSize;
  // Paging stops at NASA's own depth limit, or at the reported total.
  const reachable = Math.min(result.total, MAX_REACHABLE_RESULTS, MAX_BROWSE_PAGE * result.pageSize);
  // A short or empty page while the total says more remains is a passing
  // fault (as in internet-archive.js), not the end: the Library keeps the
  // cursor and asks for the same page again. The same page short for the
  // SHORT_PAGES_BEFORE_END-th time in a row is taken as the real end (a
  // total that overstates what NASA returns).
  const runKey = `${seed}\n${result.pageSize}`;
  const short = result.total > 0 && result.rawCount < result.pageSize && start + result.rawCount < reachable;
  if (short && shortPageRun(runKey, pageNumber) < SHORT_PAGES_BEFORE_END) {
    throw new Error(`NASA returned a transient ${result.rawCount === 0 ? 'empty' : 'incomplete'} page`);
  }
  shortPageRuns.delete(runKey);
  return {
    items: result.items,
    cursor: { seed, page: pageNumber + 1 },
    exhausted: short || (result.total > 0 ? start + result.rawCount >= reachable : result.rawCount < result.pageSize),
  };
}

// Per query (seed and page size): the page last received short while the
// total said more remained, and how many times in a row. Bounded.
const SHORT_PAGES_BEFORE_END = 3;
const MAX_SHORT_PAGE_RUNS = 32;
const shortPageRuns = new Map();

/** Counts one more short answer for `page`; another page starts again at 1. */
function shortPageRun(key, page) {
  const previous = shortPageRuns.get(key);
  const count = previous?.page === page ? previous.count + 1 : 1;
  shortPageRuns.delete(key);
  shortPageRuns.set(key, { page, count });
  while (shortPageRuns.size > MAX_SHORT_PAGE_RUNS) shortPageRuns.delete(shortPageRuns.keys().next().value);
  return count;
}

export async function random(opts = {}) {
  const items = await browse({ ...opts, limit: opts.limit || 12 });
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
