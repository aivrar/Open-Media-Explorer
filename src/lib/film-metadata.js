import { filmMetadataCacheKey, filmTitle, filmWikipediaTarget, normalize, normalizeFilmGenre as genre, yearOf } from './film-fields.js';
import { getFilmOverride } from './film-overrides.js';
import { getJson } from './http.js';
import { safeExternalUrl } from './item-model.js';
import { getState } from './state.js';

export { filmMetadataCacheKey, parseImdbInput } from './film-fields.js';

const STORAGE_KEY = 'worldmedia.filmmeta.v1';
const LIMIT = 200;
const hits = new Map();
const misses = new Set();
const pending = new Map();
let loaded = false;
const text = (value, limit = 160) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const qid = value => typeof value === 'string' && /^Q\d+$/.test(value) ? value : '';
const unique = values => [...new Set(values.filter(Boolean))];

export function localFilmGenres(movie, override = getFilmOverride(movie)) {
  if (Array.isArray(override?.genres)) return [...override.genres];
  const { genre: tags, rel } = movie?.entry || {};
  const folders = String(rel || '').split(/[\\/]/).slice(0, -1);
  return unique([
    ...String(tags || '').split(/[,;/&]/).map(part => genre(part)),
    ...folders.flatMap(part => part.split(/[,;&]/).map(name => genre(name, true))),
  ]);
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

const wikiKey = title => 'wiki:' + title;

export function getCachedFilmMetadata(movie, { touch = true, override = getFilmOverride(movie) } = {}) {
  return cached(override?.wikiTitle ? wikiKey(override.wikiTitle) : filmMetadataCacheKey(movie), touch);
}

function cached(key, touch = true) {
  load();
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
  return rememberPage(page, key, signal);
}

async function lookupArticle(target, key, signal) {
  const response = await request('en.wikipedia.org', {
    action: 'query', titles: target.title, prop: 'extracts|info|pageprops',
    exintro: 1, explaintext: 1, exchars: 900, inprop: 'url',
    ppprop: 'wikibase_item|disambiguation', redirects: 1, formatversion: 2,
  }, signal);
  const page = response.query?.pages?.[0];
  if (!page || page.missing || page.invalid || !text(page.extract) ||
      Object.hasOwn(page.pageprops || {}, 'disambiguation')) return null;
  const article = filmWikipediaTarget(page.title) || target;
  return rememberPage({
    wikiTitle: article.title, wikiUrl: page.fullurl || article.url,
    synopsis: page.extract, wikidataId: qid(page.pageprops?.wikibase_item),
  }, key, signal);
}

async function rememberPage(page, key, signal) {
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

// Explicit editor requests always use an exact article. Background readers check settings first.
export async function fetchFilmByWikipediaTitle(wikiTitle, { signal } = {}) {
  signal?.throwIfAborted();
  const target = filmWikipediaTarget(wikiTitle);
  if (!target) return null;
  const key = wikiKey(target.title);
  return cached(key) || sharedLookup(key, signal, inner => lookupArticle(target, key, inner));
}

// Keep user edits out of the disposable cache, even when two files share a title.
export function resolveFilmDisplayMetadata(movie, data, override = getFilmOverride(movie)) {
  if (!override) return data;
  const result = { ...data };
  const target = filmWikipediaTarget(override.wikiTitle);
  if (target && !data?.wikiUrl) {
    result.wikiTitle = target.title;
    result.wikiUrl = target.url;
  }
  for (const field of ['synopsis', 'tagline', 'rating', 'directors', 'cast']) {
    if (override[field]?.length) result[field] = override[field];
  }
  if (Array.isArray(override.genres)) result.genres = override.genres;
  if (/^tt\d{5,12}$/.test(override.imdbId)) {
    result.imdbId = override.imdbId;
    result.imdbUrl = 'https://www.imdb.com/title/' + override.imdbId + '/';
  }
  return result;
}

export function filmLookupsEnabled(settings) {
  return settings?.nowPlayingWikipedia !== false && settings?.wikipedia !== false && settings?.showWikipedia !== false;
}

export async function fetchFilmMetadata(movie, { signal, enabled = true, retryMiss = false } = {}) {
  signal?.throwIfAborted();
  const override = getFilmOverride(movie);
  const allowed = enabled && filmLookupsEnabled(getState().settings);
  // Existing cache-only callers can still read an automatic hit with the network off.
  if (!allowed && override) return resolveFilmDisplayMetadata(movie, null, override);
  let data = getCachedFilmMetadata(movie, { override });
  if (!data && allowed) {
    if (override?.wikiTitle) {
      data = await fetchFilmByWikipediaTitle(override.wikiTitle, { signal });
    } else {
      const key = filmMetadataCacheKey(movie);
      if (retryMiss) misses.delete(key);
      if (key && !misses.has(key)) data = await sharedLookup(key, signal, inner => lookup(movie, key, inner));
    }
  }
  return resolveFilmDisplayMetadata(movie, data, override);
}

// Each reader owns its cancellation. Only the last reader leaving stops the shared request.
function sharedLookup(key, signal, start) {
  let task = pending.get(key);
  if (!task) {
    task = { controller: new AbortController(), readers: 0 };
    pending.set(key, task);
    task.promise = start(task.controller.signal).finally(() => {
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
