import { videoTitle } from './computer-catalog.js';
import { getJson } from './http.js';
import { safeExternalUrl } from './item-model.js';
import { getState } from './state.js';

const STORAGE_KEY = 'worldmedia.filmmeta.v1';
const LIMIT = 200;
const hits = new Map();
const misses = new Set();
const pending = new Map();
let loaded = false;
const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const qid = value => typeof value === 'string' && /^Q\d+$/.test(value) ? value : '';
const unique = values => [...new Set(values.filter(Boolean))];
const known = new Map([
  'Action', 'Adventure', 'Animation', 'Anime', 'Biography', 'Comedy', 'Crime', 'Documentary',
  'Drama', 'Family', 'Fantasy', 'Film Noir', 'History', 'Horror', 'Musical', 'Mystery', 'Romance',
  'Sci-Fi', 'Thriller', 'War', 'Western', 'Classics',
].map(name => [name.toLowerCase(), name]));
for (const [key, name] of Object.entries({
  comedies: 'Comedy', documentaries: 'Documentary', biographies: 'Biography', mysteries: 'Mystery',
  biopic: 'Biography', biographical: 'Biography', historical: 'History', animated: 'Animation',
  classic: 'Classics', noir: 'Film Noir', 'sci fi': 'Sci-Fi', scifi: 'Sci-Fi', 'science fiction': 'Sci-Fi',
  thrillers: 'Thriller', westerns: 'Western', dramas: 'Drama', musicals: 'Musical', adventures: 'Adventure',
  'comedy-drama': 'Comedy-Drama', 'film-noir': 'Film Noir', 'science-fiction': 'Sci-Fi',
})) known.set(key, name);

function genre(value, folder = false) {
  const label = text(value, 80).toLowerCase().replace(/[._\s]+/g, ' ').replace(/ (films?|movies?)$/, '').trim();
  if (known.has(label)) return known.get(label);
  if (folder || !label) return '';
  return label.replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase());
}

export function localFilmGenres(movie) {
  const { genre: tags, rel } = movie?.entry || {};
  const folders = String(rel || '').split(/[\\/]/).slice(0, -1);
  return unique([
    ...String(tags || '').split(/[,;/&]/).map(part => genre(part)),
    ...folders.flatMap(part => part.split(/[,;&]/).map(name => genre(name, true))),
  ]);
}

const videoExtension = /\.(mp4|m4v|mkv|webm|avi|wmv|mov|mpg|mpeg|ts|m2ts|mts|vob|flv|ogv|3gp|divx|asf)$/i;

function hasFolderPrefix(rel, name, slash) {
  const parts = String(rel || '').split(/[\\/]/);
  const stem = normalize(parts.pop().replace(videoExtension, ''));
  const title = normalize(name);
  if (stem === title || stem.startsWith(title + ' ')) return false;
  const folder = name.slice(0, slash).trim().toLowerCase();
  return parts.some(part => part.trim().toLowerCase() === folder);
}

function filmTitle(movie) {
  const entry = movie?.entry;
  const canonical = entry && videoTitle(entry, { titleSource: 'metadata' });
  const filename = !entry?.title && entry?.rel;
  const raw = filename || canonical || movie?.title;
  const name = typeof raw === 'string' ? raw.trim() : '';
  // Extract the basename before truncation. A single slash can be part of a title like Face/Off.
  const slash = name.lastIndexOf('/');
  const drive = /^[a-z]:/i;
  const pathLike = filename || name.includes('\\') || drive.test(name) || /^(?:~|\.\.?)?\//.test(name)
    || (slash >= 0 && (slash !== name.indexOf('/') || videoExtension.test(name)
      || hasFolderPrefix(entry?.rel, name, slash)));
  const basename = pathLike ? name.slice(Math.max(slash, name.lastIndexOf('\\')) + 1).replace(drive, '') : name;
  const title = text(basename, 512)
    .replace(videoExtension, '')
    .replace(/[._]+/g, ' ').replace(/\s+[\[(]?(?:2160p|1080p|720p|4k|blu-?ray|brrip|web-?dl|[xh]26[45])\b.*$/i, '')
    .replace(/\s+[\[(](?:18|19|20)\d\d[\])]$/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const year = yearOf(movie);
  return year && title.endsWith(' ' + year) ? title.slice(0, -5).trim() : title;
}

function yearOf(movie) {
  const year = Number(movie?.entry?.year ?? movie?.year);
  return Number.isInteger(year) && year >= 1888 && year <= 2100 ? year : 0;
}

const normalize = title => title.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function filmMetadataCacheKey(movie) {
  const title = normalize(filmTitle(movie));
  const year = yearOf(movie);
  return title && year ? title + '::' + year : title;
}

function rating(value) {
  return text(value).toUpperCase().replace(/[‐‑– ]/g, '-')
    .match(/\b(?:PG-?13|NC-?17|R|PG|G)\b/)?.[0].replace(/^(PG|NC)(\d)/, '$1-$2') || '';
}

// Validate persisted records just like new responses. Never store or trust a supplied IMDb URL.
function record(data) {
  const url = safeExternalUrl(data.wikiUrl);
  const imdbId = typeof data.imdbId === 'string' && /^tt\d{5,12}$/.test(data.imdbId) ? data.imdbId : '';
  const names = (items, max) => Array.isArray(items) ? unique(items.slice(0, max).map(item => text(item))) : [];
  return {
    synopsis: text(data.synopsis, 900), wikiTitle: text(data.wikiTitle, 300),
    wikiUrl: url.startsWith('https://en.wikipedia.org/wiki/') ? url : '',
    wikidataId: qid(data.wikidataId), description: text(data.description, 300),
    directors: names(data.directors, 3), cast: names(data.cast, 8), genres: names(data.genres, 6),
    rating: rating(data.rating), imdbId, imdbUrl: imdbId ? 'https://www.imdb.com/title/' + imdbId + '/' : '',
  };
}

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!Array.isArray(rows)) return;
    for (const row of rows.slice(-LIMIT)) {
      if (Array.isArray(row) && typeof row[0] === 'string' && text(row[1]?.synopsis)) hits.set(row[0], record(row[1]));
    }
  } catch { /* Storage may be disabled. */ }
}

function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...hits])); } catch { /* Memory only. */ }
}

export function getCachedFilmMetadata(movie, { touch = true } = {}) {
  load();
  const key = filmMetadataCacheKey(movie);
  const hit = hits.get(key);
  if (hit && touch) {
    hits.delete(key);
    hits.set(key, hit);
  }
  return hit || null;
}

export function listCachedFilmGenres() {
  load();
  return unique([...hits.values()].flatMap(hit => hit.genres)).sort();
}

export function clearFilmMetadataCache() {
  for (const task of pending.values()) task.controller.abort();
  pending.clear();
  hits.clear();
  misses.clear();
  loaded = false;
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage may be disabled. */ }
}

function pickPage(pages, title, year) {
  const subject = normalize(title);
  let best;
  let score = -Infinity;
  for (const page of Object.values(pages || {})) {
    if (!page || Object.hasOwn(page.pageprops || {}, 'disambiguation')) continue;
    const name = text(page.title, 300);
    const intro = text(page.extract, 900);
    if (!intro || /\bmay (also )?refer to\b/i.test(intro) || /\(disambiguation\)$/i.test(name)) continue;
    const base = name.replace(/\s*\([^()]*\bfilm\)$/i, '');
    if (normalize(base) !== subject || (base === name && !/\b(film|movie)\b/i.test(intro.slice(0, 250)))) continue;
    const released = name.slice(base.length).match(/\b(?:18|19|20|21)\d\d\b/) || intro.slice(0, 160).match(/\b(?:18|19|20|21)\d\d\b/);
    if (year && released && Number(released[0]) !== year) continue;
    const rank = (year && released ? 100 : 0) + (base !== name ? 10 : 0) - (Number(page.index) || 5);
    if (rank > score) {
      score = rank;
      best = { wikiTitle: name, synopsis: intro, wikiUrl: page.fullurl, wikidataId: qid(page.pageprops?.wikibase_item) };
    }
  }
  return best;
}

async function request(host, params, signal) {
  signal.throwIfAborted();
  const url = 'https://' + host + '/w/api.php?' + new URLSearchParams({ ...params, format: 'json' });
  const data = await getJson('/api/v1/proxy?url=' + encodeURIComponent(url), { signal, timeoutMs: 8000, retries: 0 });
  signal.throwIfAborted();
  if (!data || data.error || data.errors) throw new Error('Film lookup failed');
  return data;
}

async function enrich(page, signal) {
  const entities = async (ids, props) => {
    const result = await request('www.wikidata.org', { action: 'wbgetentities', ids, props, languages: 'en' }, signal);
    if (!result.entities) throw new Error('Missing Wikidata response');
    return result.entities;
  };
  const id = page.wikidataId;
  const entity = (await entities(id, 'claims|descriptions'))[id];
  const values = field => (entity?.claims?.[field] || []).filter(c => c?.rank !== 'deprecated')
    .map(c => c?.mainsnak?.datavalue?.value);
  const ids = (field, limit) => unique(values(field).map(value => qid(value?.id))).slice(0, limit);
  const directors = ids('P57', 3);
  const cast = ids('P161', 8);
  const genres = ids('P136', 6);
  const [mpaa] = ids('P1657', 1);
  const batch = unique([...directors, ...cast, ...genres, mpaa]).slice(0, 50);
  const labels = batch.length ? await entities(batch.join('|'), 'labels') : {};
  const label = key => text(labels[key]?.labels?.en?.value);
  return record({
    ...page, description: entity?.descriptions?.en?.value, imdbId: values('P345')[0],
    directors: directors.map(label), cast: cast.map(label), genres: genres.map(key => genre(label(key))), rating: label(mpaa),
  });
}

async function lookup(movie, key, signal) {
  const title = filmTitle(movie);
  const year = yearOf(movie);
  let page;
  for (const query of year ? [title + ' ' + year + ' film', title + ' film'] : [title + ' film']) {
    const response = await request('en.wikipedia.org', {
      action: 'query', generator: 'search', gsrsearch: query, gsrlimit: 5, prop: 'extracts|info|pageprops',
      exintro: 1, explaintext: 1, exchars: 900, exlimit: 5, inprop: 'url', ppprop: 'wikibase_item|disambiguation', redirects: 1, formatversion: 2,
    }, signal);
    page = pickPage(response.query?.pages, title, year);
    if (page) break;
  }
  signal.throwIfAborted();
  if (!page) {
    misses.add(key);
    if (misses.size > LIMIT) misses.delete(misses.values().next().value);
    return null;
  }
  let result;
  try {
    result = page.wikidataId ? await enrich(page, signal) : record(page);
  } catch {
    signal.throwIfAborted();
    return record(page); // Show Wikipedia now, retry Wikidata on the next visit.
  }
  signal.throwIfAborted();
  hits.set(key, result);
  if (hits.size > LIMIT) hits.delete(hits.keys().next().value);
  persist();
  return result;
}

// Each reader owns its cancellation. Only the last reader leaving stops the shared request.
export async function fetchFilmMetadata(movie, { signal, enabled = true } = {}) {
  signal?.throwIfAborted();
  const hit = getCachedFilmMetadata(movie);
  const key = filmMetadataCacheKey(movie);
  const settings = getState().settings;
  if (hit || !key || !enabled || settings.nowPlayingWikipedia === false || settings.wikipedia === false || misses.has(key)) return hit;
  let task = pending.get(key);
  if (!task) {
    task = { controller: new AbortController(), readers: 0 };
    pending.set(key, task);
    task.promise = lookup(movie, key, task.controller.signal).finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
  }
  task.readers++;
  return new Promise((resolve, reject) => {
    function abort() {
      if (--task.readers === 0 && pending.get(key) === task) {
        pending.delete(key);
        task.controller.abort();
      }
      reject(signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
    task.promise.then(resolve, reject).finally(() => signal?.removeEventListener('abort', abort));
  });
}
