/**
 * 3D Overlays: finding models (Built-in: the bundled animated models and the
 * forms made from maths; the user's own 3D folder, Internet Archive .glb items, Wikimedia Commons
 * .stl files, Poly Haven models) and loading one as a mesh. Every network
 * call goes through `deps` (getJson, getArrayBuffer; lib/http.js by default;
 * the app's own files: getLocalJson, getLocalArrayBuffer and the folder's
 * token-checked routes: getUserPackJson, getUserPackArrayBuffer), so the
 * tests run without a network. Parsed meshes are kept in a small
 * most-recently-used cache.
 */

import { BUILTIN_3D_MODELS, buildBuiltinMesh } from './model3d-builtin.js';
import { parseGlb, parseGltfParts, parseStl } from './model3d-parser.js';

export const MODEL3D_QUICK_CHIPS = Object.freeze(['Skull', 'Cat', 'Robot', 'Ghost', 'Alien', 'Crystal', 'Statue', 'Spaceship']);
export const MODEL3D_SOURCE_LABELS = Object.freeze({
  builtin: 'Built-in',
  'user-pack': 'My 3D Folder',
  'internet-archive': 'Internet Archive',
  wikimedia: 'Wikimedia',
  polyhaven: 'Poly Haven',
  local: 'Local file',
});
/** The bundled models, part of Built-in (Vite serves public/models3d at
 *  /models3d), downloaded Built-in packs (worldmedia_models3d_packs.py,
 *  stored in WorldMediaWindows-data/models3d-packs), and the user's folder
 *  (worldmedia_models3d.py, read only). */
export const MODEL3D_PACK_BASE = '/models3d/';
export const MODEL3D_PACK_MANIFEST = '/models3d/manifest.json';
export const MODEL3D_BUILTIN_PACKS_BASE = '/api/v1/models3d-packs/files/';
export const MODEL3D_BUILTIN_PACKS_MANIFEST = '/api/v1/models3d-packs/manifest';
export const MODEL3D_USER_PACK_BASE = '/api/v1/models3d/';
export const MODEL3D_USER_PACK_MANIFEST = '/api/v1/models3d/manifest';
export const MODEL3D_PACK_MAX_BYTES = 25 * 1024 * 1024;
/** Most models read from one manifest (also the most a search gives, so a
 *  whole My 3D Folder, subfolders and all, can be listed and shuffled). */
export const MODEL3D_PACK_MAX_MODELS = 2000;
/** Most folder levels above a My 3D Folder model (a/b/c/d/model.glb). */
export const MODEL3D_PACK_MAX_DEPTH = 4;
/** Most cards asked of each outside site (Internet Archive, Wikimedia, Poly
 *  Haven) per search: a limit up to MODEL3D_NETWORK_MAX is passed on as it
 *  is; a larger one (only asked for to take in a whole My 3D Folder) asks
 *  each site for the usual MODEL3D_NETWORK_DEFAULT, never hundreds. */
export const MODEL3D_NETWORK_MAX = 60;
export const MODEL3D_NETWORK_DEFAULT = 24;
const PACK_FILE = /^[A-Za-z0-9._-]{1,120}\.glb$/;
const PACK_FOLDER = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const RESERVED_NAME = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9]|lpt[1-9])$/i;
const PACK_PATH_MAX = 240;
const isReservedName = (name) => RESERVED_NAME.test(name.split('.')[0].trimEnd());
/** A bundled model's file: a plain .glb name (no folders). */
const isSafePackFile = (file) => typeof file === 'string' && PACK_FILE.test(file) && !file.startsWith('.') && !file.includes('..');
const isSafePackFolder = (name) => PACK_FOLDER.test(name) && !/[. ]$/.test(name) && !name.includes('..') && !isReservedName(name);
/** A My 3D Folder model's file, as worldmedia_models3d.py allows it: a .glb
 *  name, or a relative path to one (forward slashes, at most
 *  MODEL3D_PACK_MAX_DEPTH folders; no '..', backslash, '%' or control
 *  characters). */
export function isSafeUserPackFile(file) {
  if (typeof file !== 'string' || !file || file.length > PACK_PATH_MAX) return false;
  if (/[\\%\x00-\x1f\x7f]/.test(file) || file.includes('..') || file.includes('//') || file.startsWith('/') || file.endsWith('/')) return false;
  const parts = file.split('/');
  if (parts.length > MODEL3D_PACK_MAX_DEPTH + 1) return false;
  const name = parts.pop();
  return parts.every(isSafePackFolder) && isSafePackFile(name) && !isReservedName(name);
}
/** The folder (relative to My 3D Folder or a downloaded Built-in pack) a
 *  model card came from: '' for the top folder and every other source.
 *  Saved cards keep it in their file. */
export function model3dFolderOf(card) {
  if (!card || (card.source !== 'user-pack' && !isDownloadedPackModel3d(card))) return '';
  if (typeof card.folder === 'string' && card.folder && isSafeUserPackFile(`${card.folder}/a.glb`)) return card.folder;
  const file = typeof card.identifier === 'string' ? card.identifier : '';
  const at = file.lastIndexOf('/');
  return at > 0 && isSafeUserPackFile(file) ? file.slice(0, at) : '';
}
/** A folder path as a label: 'duos_and_trios' -> 'Duos And Trios',
 *  'dancers/duos' -> 'Dancers / Duos'. */
export function formatModel3dFolder(folder) {
  if (typeof folder !== 'string') return '';
  return folder.split('/').map((part) => part.replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/(^|\s)([a-z])/g, (_, space, letter) => space + letter.toUpperCase())).filter(Boolean).join(' / ');
}
const NETWORK_SOURCES = Object.freeze(['internet-archive', 'wikimedia', 'polyhaven']);
const KNOWN_SOURCES = Object.freeze(['builtin', 'user-pack', ...NETWORK_SOURCES]);
/** A source id as saved by an older version, as it is now ('pack': the
 *  bundled models on their own, part of Built-in now). */
const LEGACY_SOURCES = Object.freeze({ pack: 'builtin' });
const currentSource = (id) => (typeof id === 'string' && Object.hasOwn(LEGACY_SOURCES, id) ? LEGACY_SOURCES[id] : id);
/** Whether `card` is one of the bundled .glb models (Built-in, or a card
 *  saved by an older version under 'pack'). */
export function isBundledModel3d(card) {
  if (!card || typeof card.id !== 'string') return false;
  if (card.source === 'pack') return true;
  return card.source === 'builtin' && (card.bundled === true || card.id.startsWith('pack:'));
}
/** Whether `card` is a downloaded 3D pack .glb model (Built-in, served from
 *  WorldMediaWindows-data/models3d-packs). */
export function isDownloadedPackModel3d(card) {
  if (!card || typeof card.id !== 'string') return false;
  return card.source === 'builtin' && (card.downloadedPack === true || card.id.startsWith('bpack:'));
}
/** Encodes each path segment on its own: slashes stay, a space is %20. */
const encodePackPath = (file) => file.split('/').map(encodeURIComponent).join('/');
/** Largest download per source (bytes). */
export const MODEL3D_IA_MAX_BYTES = 10 * 1024 * 1024;
/** Internet Archive items larger than this in all (big game dumps) are not
 *  listed: their .glb files are rarely small enough to show. */
export const MODEL3D_IA_MAX_ITEM_BYTES = 25 * 1024 * 1024;
export const MODEL3D_WIKIMEDIA_MAX_BYTES = 8 * 1024 * 1024;
export const MODEL3D_POLYHAVEN_MAX_BYTES = 10 * 1024 * 1024;
/** Parsed meshes kept (by card id). */
export const MODEL3D_CACHE_MAX = 8;

const IA_FORMAT = 'GL Transmission Format Binary';
let polyhavenCatalog = new WeakMap(); // getJson -> completed asset map
let packCatalog = new WeakMap(); // getLocalJson -> the bundled models' cards
const meshCache = new Map(); // card id -> mesh (most recent last)
const localMeshes = new Map(); // local card id -> mesh
const LOCAL_MAX_BYTES = 64 * 1024 * 1024;

async function defaultDeps() {
  const http = await import('../lib/http.js');
  return { getJson: http.getJson, getArrayBuffer: http.getArrayBuffer };
}

async function resolveDeps(deps) {
  if (deps?.getJson && deps?.getArrayBuffer) return deps;
  const base = await defaultDeps();
  return { ...base, ...(deps || {}) };
}

/** The app's own files (never through the outside proxy). */
async function localResponse(url, signal) {
  const response = await fetch(url, { method: 'GET', cache: 'no-cache', credentials: 'same-origin', ...(signal ? { signal } : {}) });
  if (!response.ok) throw new Error(`The 3D pack file could not be read (${response.status}).`);
  return response;
}
async function defaultLocalJson(url, { signal } = {}) {
  return (await localResponse(url, signal)).json();
}
async function defaultLocalArrayBuffer(url, { signal, maxBytes = MODEL3D_PACK_MAX_BYTES } = {}) {
  const buffer = await (await localResponse(url, signal)).arrayBuffer();
  if (buffer.byteLength > maxBytes) throw new Error('The 3D model file is too large.');
  return buffer;
}
/** The user's folder: token-checked routes of the app's own server. */
async function defaultUserPackJson(path, { signal } = {}) {
  const { controlRequest } = await import('../lib/capture-client.js');
  return controlRequest(path, { signal, ownConnection: true });
}
async function defaultUserPackArrayBuffer(path, { signal, maxBytes = MODEL3D_PACK_MAX_BYTES } = {}) {
  const { controlRequest } = await import('../lib/capture-client.js');
  const blob = await controlRequest(path, { signal, ownConnection: true, responseType: 'blob' });
  if (!blob || blob.size > maxBytes) throw new Error('The 3D model file is too large.');
  return blob.arrayBuffer();
}
const packDeps = (deps) => ({
  getLocalJson: deps?.getLocalJson || defaultLocalJson,
  getLocalArrayBuffer: deps?.getLocalArrayBuffer || defaultLocalArrayBuffer,
  getUserPackJson: deps?.getUserPackJson || defaultUserPackJson,
  getUserPackArrayBuffer: deps?.getUserPackArrayBuffer || defaultUserPackArrayBuffer,
});

const clean = (text, most = 160) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, most);
const words = (query) => clean(query, 120).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Built-in models matching `query` (all of them for no words). */
export function builtinMatches(query) {
  const terms = words(query);
  const all = BUILTIN_3D_MODELS.map((model) => ({ ...model, tags: model.tags.slice() }));
  if (!terms.length) return all;
  return all.filter((model) => {
    const haystack = `${model.title} ${model.tags.join(' ')}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  });
}

/** The cards of a 3D pack manifest ({ version: 1, models: [{ id, title,
 *  file, tags, rig, animated }] }) for `source`: well-formed ones only,
 *  each file once. The bundled models ('builtin', the default; the old
 *  'pack' too) keep their pack:<name> ids, so saved and hidden ones still
 *  match, and are marked bundled; 'builtin-pack' cards are downloaded packs
 *  under Built-in (id bpack:<file>, downloadedPack: true, folder when in a
 *  pack subfolder); 'user-pack' cards are user3d:<file>, and one from a
 *  subfolder (file 'aliens/gray.glb') has `folder` ('aliens'). */
export function packCards(manifest, source = 'builtin') {
  const models = Array.isArray(manifest?.models) ? manifest.models.slice(0, MODEL3D_PACK_MAX_MODELS) : [];
  const downloadedPack = source === 'builtin-pack';
  const bundled = !downloadedPack && currentSource(source) !== 'user-pack';
  const cardSource = bundled || downloadedPack ? 'builtin' : 'user-pack';
  const prefix = bundled ? 'pack:' : (downloadedPack ? 'bpack:' : 'user3d:');
  const out = [];
  const seen = new Set();
  for (const model of models) {
    const file = typeof model?.file === 'string' ? model.file : '';
    if (!(bundled ? isSafePackFile(file) : isSafeUserPackFile(file)) || seen.has(file.toLowerCase())) continue;
    seen.add(file.toLowerCase());
    const idPattern = bundled ? /^[A-Za-z0-9:._-]{1,160}$/ : /^[A-Za-z0-9:._/-]{1,260}$/;
    const givenId = typeof model.id === 'string' && idPattern.test(model.id) && !model.id.includes('..') ? model.id : '';
    const id = givenId.startsWith(prefix) ? givenId : `${prefix}${bundled ? file.replace(/\.glb$/i, '') : file}`;
    const tags = (Array.isArray(model.tags) ? model.tags : []).map((tag) => clean(tag, 40).toLowerCase()).filter(Boolean).slice(0, 16);
    const card = {
      id, source: cardSource, title: clean(model.title) || file.split('/').pop().replace(/\.glb$/i, ''), url: '', format: 'glb', identifier: file, tags,
    };
    if (bundled) {
      card.bundled = true;
      card.file = file;
    } else {
      if (downloadedPack) card.downloadedPack = true;
      if (file.includes('/')) card.folder = file.slice(0, file.lastIndexOf('/'));
    }
    if (model.animated === true) card.animated = true;
    if (typeof model.rig === 'string' && /^[a-z0-9_-]{1,40}$/i.test(model.rig)) card.rig = model.rig;
    out.push(card);
  }
  return out;
}

/** Pack cards matching `query` (all of them for no words; none matching
 *  while other sources are searched too, else all). */
function packMatches(cards, query, alone) {
  const terms = words(query);
  if (!terms.length) return cards;
  const matched = cards.filter((card) => {
    const folder = (card.folder || '').replace(/[_/-]/g, ' ');
    const haystack = `${card.title} ${card.tags.join(' ')} ${card.rig || ''} ${folder}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  });
  return matched.length || !alone ? matched : cards;
}

/** Reads and caches the bundled models' manifest once it yields models
 *  (a failed, damaged or empty read is never cached, so later calls retry). */
async function loadPackCards(signal, deps) {
  signal?.throwIfAborted();
  const { getLocalJson } = packDeps(deps);
  let cards = packCatalog.get(getLocalJson);
  if (!cards) {
    cards = packCards(await getLocalJson(MODEL3D_PACK_MANIFEST, { signal }), 'builtin');
    signal?.throwIfAborted();
    if (cards.length) packCatalog.set(getLocalJson, cards);
  }
  return cards;
}

/** The bundled animated models (their manifest read once). */
export async function searchPack(query, limit, signal, deps, alone = true) {
  const cards = await loadPackCards(signal, deps);
  return packMatches(cards, query, alone).slice(0, limit);
}

/** Built-in: the bundled starter models, any downloaded 3D model packs
 *  (models3d-packs), and the procedural forms. Searched alone and nothing
 *  matching: all of them. `onTotal(count)`: how many Built-in models exist
 *  in all (before query filtering). Unreadable manifests fail silently. */
export async function searchBuiltin(query, limit, signal, deps, alone = true, onTotal = null) {
  signal?.throwIfAborted();
  let allBundled = [];
  try {
    allBundled = await loadPackCards(signal, deps);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
  }
  signal?.throwIfAborted();
  let allDownloaded = [];
  try {
    const { getUserPackJson } = packDeps(deps);
    const manifest = await getUserPackJson(MODEL3D_BUILTIN_PACKS_MANIFEST, { signal });
    signal?.throwIfAborted();
    allDownloaded = packCards(manifest, 'builtin-pack');
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
  }
  signal?.throwIfAborted();
  if (typeof onTotal === 'function') onTotal(allBundled.length + allDownloaded.length + BUILTIN_3D_MODELS.length);
  const bundled = packMatches(allBundled, query, false);
  const downloaded = packMatches(allDownloaded, query, false);
  const forms = builtinMatches(query);
  if (!bundled.length && !downloaded.length && !forms.length && alone) {
    return [...allBundled, ...allDownloaded, ...builtinMatches('')].slice(0, limit);
  }
  return [...bundled, ...downloaded, ...forms].slice(0, limit);
}

/** The user's own 3D folder: asked each time (new files show up); nothing
 *  there, or the app's server not reachable, is simply no models.
 *  `onTotal(count)`: how many models the folder has (before the query). */
export async function searchUserPack(query, limit, signal, deps, alone = true, onTotal = null) {
  signal?.throwIfAborted();
  const { getUserPackJson } = packDeps(deps);
  let manifest = null;
  try {
    manifest = await getUserPackJson(MODEL3D_USER_PACK_MANIFEST, { signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return [];
  }
  signal?.throwIfAborted();
  const cards = packCards(manifest, 'user-pack');
  if (typeof onTotal === 'function') onTotal(cards.length);
  return packMatches(cards, query, alone).slice(0, limit);
}

async function searchInternetArchive(query, limit, signal, deps) {
  const terms = (clean(query, 120).match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  let q = `format:"${IA_FORMAT}"`;
  if (terms) q += ` AND (${terms})`;
  const params = new URLSearchParams();
  params.set('q', q);
  params.append('fl[]', 'identifier');
  params.append('fl[]', 'title');
  params.append('fl[]', 'item_size');
  params.append('sort[]', 'downloads desc');
  params.set('rows', String(limit));
  params.set('output', 'json');
  const data = await deps.getJson(`https://archive.org/advancedsearch.php?${params.toString()}`, { signal, maxBytes: 2 * 1024 * 1024 });
  if (!Array.isArray(data?.response?.docs)) throw new Error('Internet Archive did not return search results.');
  const docs = data.response.docs;
  return docs
    .filter((doc) => typeof doc?.identifier === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(doc.identifier))
    .filter((doc) => {
      // A size the search does not give (or not a number) keeps the item.
      const size = Number(doc.item_size);
      return !(Number.isFinite(size) && size > MODEL3D_IA_MAX_ITEM_BYTES);
    })
    .map((doc) => ({
      id: `ia:${doc.identifier}`,
      source: 'internet-archive',
      title: clean(Array.isArray(doc.title) ? doc.title[0] : doc.title) || doc.identifier,
      url: '',
      format: 'glb',
      identifier: doc.identifier,
    }));
}

async function searchWikimedia(query, limit, signal, deps) {
  const terms = clean(query, 120);
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: String(Math.min(50, limit * 2)),
    gsrsearch: `filetype:3d ${terms}`.trim(),
    prop: 'imageinfo',
    iiprop: 'url|size|mime',
  });
  const data = await deps.getJson(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, { signal, maxBytes: 2 * 1024 * 1024 });
  if (data?.error) throw new Error('Wikimedia did not return search results.');
  const pages = data?.query?.pages && typeof data.query.pages === 'object' ? Object.values(data.query.pages) : [];
  pages.sort((a, b) => (Number(a?.index) || 0) - (Number(b?.index) || 0));
  const out = [];
  for (const page of pages) {
    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    const url = typeof info?.url === 'string' ? info.url : '';
    const size = Number(info?.size);
    const cleanUrl = url.split(/[?#]/)[0];
    if (!/^https:\/\/upload\.wikimedia\.org\/.+\.stl$/i.test(cleanUrl)) continue;
    if (!(size > 0 && size <= MODEL3D_WIKIMEDIA_MAX_BYTES)) continue;
    const title = clean(String(page.title || '').replace(/^File:/i, '').replace(/\.stl$/i, '').replace(/_/g, ' '));
    out.push({
      id: `wm:${page.pageid ?? title}`, source: 'wikimedia', title: title || 'Wikimedia model', url, format: 'stl', identifier: String(page.pageid ?? ''),
    });
  }
  // Twice as many are asked for (many are not small .stl files): at most `limit` kept.
  return out.slice(0, limit);
}

async function polyhavenAssets(signal, deps) {
  signal?.throwIfAborted();
  const { getJson } = deps;
  const cached = polyhavenCatalog.get(getJson);
  if (cached) return cached;
  const data = await getJson('https://api.polyhaven.com/assets?type=models', { signal, maxBytes: 8 * 1024 * 1024 });
  signal?.throwIfAborted();
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Poly Haven did not return its model catalog.');
  polyhavenCatalog.set(getJson, data);
  return data;
}

async function searchPolyhaven(query, limit, signal, deps) {
  const assets = await polyhavenAssets(signal, deps);
  const terms = words(query);
  const out = [];
  for (const [id, asset] of Object.entries(assets)) {
    if (!/^[a-z0-9_-]{1,100}$/i.test(id)) continue;
    const name = clean(asset?.name) || id;
    const tags = [...(Array.isArray(asset?.tags) ? asset.tags : []), ...(Array.isArray(asset?.categories) ? asset.categories : [])].map((tag) => String(tag).toLowerCase());
    const haystack = `${name.toLowerCase()} ${id.toLowerCase()} ${tags.join(' ')}`;
    if (terms.length && !terms.some((term) => haystack.includes(term))) continue;
    out.push({
      id: `ph:${id}`, source: 'polyhaven', title: name, url: '', format: 'glb', identifier: id, downloads: Number(asset?.download_count) || 0,
    });
  }
  out.sort((a, b) => b.downloads - a.downloads);
  return out.slice(0, limit).map(({ downloads, ...card }) => card);
}

/**
 * Model cards from every chosen source, taken in turn (one from each, then
 * the next of each), each id once, hidden ids left out, at most `limit`
 * (up to MODEL3D_PACK_MAX_MODELS, so a whole My 3D Folder fits; each
 * outside site is still asked for few: MODEL3D_NETWORK_MAX).
 * A source that fails is skipped; when every source fails the first error
 * is thrown. `onUserPackTotal(count)`: the My 3D Folder model count, when
 * the folder was read.
 */
export async function searchModels3d({
  sources = ['builtin'], query = '', hidden = [], limit = 24, signal, deps, onUserPackTotal = null, onBuiltinTotal = null,
} = {}) {
  const chosen = (Array.isArray(sources) ? sources : []).map(currentSource).filter((id) => KNOWN_SOURCES.includes(id));
  const list = chosen.length ? [...new Set(chosen)] : ['builtin'];
  const needsNetwork = list.some((id) => NETWORK_SOURCES.includes(id));
  const tools = needsNetwork ? await resolveDeps(deps) : deps;
  const most = Math.max(1, Math.min(MODEL3D_PACK_MAX_MODELS, Math.floor(Number(limit)) || 24));
  const networkMost = most > MODEL3D_NETWORK_MAX ? MODEL3D_NETWORK_DEFAULT : most;
  const runs = list.map((id) => {
    // Only Built-in chosen and nothing matched: all of it.
    if (id === 'builtin') return searchBuiltin(query, most, signal, deps, list.length === 1, onBuiltinTotal);
    if (id === 'user-pack') return searchUserPack(query, most, signal, deps, list.length === 1, onUserPackTotal);
    if (id === 'internet-archive') return searchInternetArchive(query, networkMost, signal, tools);
    if (id === 'wikimedia') return searchWikimedia(query, networkMost, signal, tools);
    return searchPolyhaven(query, networkMost, signal, tools);
  });
  const settled = await Promise.allSettled(runs);
  signal?.throwIfAborted();
  const lists = settled.map((result) => (result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : []));
  if (settled.every((result) => result.status === 'rejected')) throw settled[0].reason;
  const skip = new Set(Array.isArray(hidden) ? hidden : []);
  const seen = new Set();
  const out = [];
  for (let round = 0; out.length < most; round += 1) {
    let any = false;
    for (const items of lists) {
      if (round >= items.length) continue;
      any = true;
      const card = items[round];
      if (!card?.id || seen.has(card.id) || skip.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
      if (out.length >= most) break;
    }
    if (!any) break;
  }
  return out;
}

function remember(id, mesh) {
  meshCache.delete(id);
  meshCache.set(id, mesh);
  while (meshCache.size > MODEL3D_CACHE_MAX) meshCache.delete(meshCache.keys().next().value);
  return mesh;
}

/** The largest-allowed, smallest .glb of an Internet Archive item. */
async function internetArchiveMesh(card, signal, deps) {
  const identifier = String(card.identifier || card.id.slice(3));
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(identifier)) throw new Error('This item cannot be loaded.');
  const meta = await deps.getJson(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, { signal, maxBytes: 4 * 1024 * 1024 });
  const files = (Array.isArray(meta?.files) ? meta.files : [])
    .filter((file) => typeof file?.name === 'string' && /\.glb$/i.test(file.name))
    .map((file) => ({ name: file.name, size: Number(file.size) || 0 }))
    .filter((file) => file.size > 0 && file.size <= MODEL3D_IA_MAX_BYTES
      && file.name.split('/').every((segment) => segment && segment !== '.' && segment !== '..'))
    .sort((a, b) => a.size - b.size);
  if (!files.length) throw new Error('No small .glb file in this item.');
  let failed;
  for (const file of files.slice(0, 3)) {
    const path = file.name.split('/').map(encodeURIComponent).join('/');
    try {
      const buffer = await deps.getArrayBuffer(`https://archive.org/download/${encodeURIComponent(identifier)}/${path}`, { signal, maxBytes: MODEL3D_IA_MAX_BYTES });
      return parseGlb(buffer);
    } catch (error) {
      signal?.throwIfAborted();
      failed = error;
    }
  }
  throw failed;
}

/** Every { url, size } under `node` whose url ends in `extension`. */
function filesNamed(node, extension, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return out;
  if (typeof node.url === 'string' && node.url.toLowerCase().split('?')[0].endsWith(extension)) out.push(node);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'include' && value && typeof value === 'object') filesNamed(value, extension, out, depth + 1);
  }
  return out;
}

const polyhavenDownload = (url) => typeof url === 'string' && /^https:\/\/dl\.polyhaven\.(?:org|com)\//i.test(url);

async function polyhavenMesh(card, signal, deps) {
  const identifier = String(card.identifier || card.id.slice(3));
  if (!/^[a-z0-9_-]{1,100}$/i.test(identifier)) throw new Error('This model cannot be loaded.');
  const files = await deps.getJson(`https://api.polyhaven.com/files/${encodeURIComponent(identifier)}`, { signal, maxBytes: 2 * 1024 * 1024 });
  const preferSmall = (list) => list
    .filter((file) => polyhavenDownload(file.url) && (!(Number(file.size) > 0) || Number(file.size) <= MODEL3D_POLYHAVEN_MAX_BYTES))
    .sort((a, b) => Number(/1k/i.test(b.url)) - Number(/1k/i.test(a.url)) || (Number(a.size) || 0) - (Number(b.size) || 0));
  const glb = preferSmall(filesNamed(files, '.glb'))[0];
  let glbError;
  if (glb) {
    try {
      return parseGlb(await deps.getArrayBuffer(glb.url, { signal, maxBytes: MODEL3D_POLYHAVEN_MAX_BYTES }));
    } catch (error) {
      signal?.throwIfAborted();
      glbError = error;
    }
  }
  // A .gltf: its description, its .bin buffers and its color texture.
  const gltf = preferSmall(filesNamed(files?.gltf || files, '.gltf'))[0];
  if (!gltf) throw glbError || new Error('No small glTF file for this model.');
  const include = gltf.include && typeof gltf.include === 'object' ? gltf.include : {};
  const text = new TextDecoder().decode(await deps.getArrayBuffer(gltf.url, { signal, maxBytes: 2 * 1024 * 1024 }));
  let json;
  try {
    json = JSON.parse(text);
  } catch (_) {
    throw new Error('The model description is damaged.');
  }
  const definition = new TextEncoder().encode(text).byteLength;
  let budget = MODEL3D_POLYHAVEN_MAX_BYTES - definition;
  const buffers = [];
  const includedUrl = (uri) => {
    const url = Object.hasOwn(include, uri) ? include[uri]?.url : '';
    return polyhavenDownload(url) ? url : '';
  };
  for (const [index, entry] of (Array.isArray(json.buffers) ? json.buffers : []).entries()) {
    if (typeof entry?.uri === 'string' && entry.uri.startsWith('data:')) continue;
    const url = includedUrl(entry?.uri);
    if (!url) throw new Error('A Poly Haven model buffer is missing.');
    if (budget <= 0 || entry.byteLength > budget) throw new Error('The Poly Haven model is too large.');
    const buffer = await deps.getArrayBuffer(url, { signal, maxBytes: budget });
    if (buffer.byteLength > budget) throw new Error('The Poly Haven model is too large.');
    budget -= buffer.byteLength;
    buffers[index] = buffer;
  }
  const mesh = parseGltfParts({ json, buffers });
  const imageUrl = includedUrl(mesh.textureUri);
  if (imageUrl && budget > 0 && typeof Blob === 'function') {
    try {
      const bytes = await deps.getArrayBuffer(imageUrl, { signal, maxBytes: Math.min(budget, 4 * 1024 * 1024) });
      const image = json.images.find((entry) => entry?.uri === mesh.textureUri);
      mesh.textureBlob = new Blob([bytes], { type: image?.mimeType || (/\.png$/i.test(mesh.textureUri) ? 'image/png' : 'image/jpeg') });
    } catch (error) {
      if (error?.name === 'AbortError') throw error; // The shape can show without the texture.
    }
  }
  return mesh;
}

/** The mesh for `card` (cached by id; local files from their own store). */
export async function loadModel3dMesh(card, { signal, deps } = {}) {
  signal?.throwIfAborted();
  if (!card || typeof card.id !== 'string') throw new Error('No model chosen.');
  const bundled = isBundledModel3d(card);
  const downloadedPack = isDownloadedPackModel3d(card);
  if (card.source === 'builtin' && !bundled && !downloadedPack) return buildBuiltinMesh(card.id);
  if (bundled || downloadedPack || card.source === 'user-pack') {
    if (meshCache.has(card.id)) return remember(card.id, meshCache.get(card.id));
    const file = String(card.identifier || card.file || '');
    if (!(bundled ? isSafePackFile(file) : isSafeUserPackFile(file))) throw new Error('This model cannot be loaded.');
    const tools = packDeps(deps);
    const path = encodePackPath(file);
    let buffer;
    if (bundled) {
      buffer = await tools.getLocalArrayBuffer(`${MODEL3D_PACK_BASE}${path}`, { signal, maxBytes: MODEL3D_PACK_MAX_BYTES });
    } else if (downloadedPack) {
      buffer = await tools.getUserPackArrayBuffer(`${MODEL3D_BUILTIN_PACKS_BASE}${path}`, { signal, maxBytes: MODEL3D_PACK_MAX_BYTES });
    } else {
      buffer = await tools.getUserPackArrayBuffer(`${MODEL3D_USER_PACK_BASE}${path}`, { signal, maxBytes: MODEL3D_PACK_MAX_BYTES });
    }
    signal?.throwIfAborted();
    return remember(card.id, parseGlb(buffer));
  }
  if (card.source === 'local') {
    const mesh = localMeshes.get(card.id);
    if (!mesh) throw new Error('Open the file again to show it.');
    return mesh;
  }
  if (meshCache.has(card.id)) return remember(card.id, meshCache.get(card.id));
  const tools = await resolveDeps(deps);
  let mesh;
  if (card.source === 'internet-archive') mesh = await internetArchiveMesh(card, signal, tools);
  else if (card.source === 'wikimedia') {
    if (!/^https:\/\/upload\.wikimedia\.org\//i.test(String(card.url || ''))) throw new Error('This file cannot be loaded.');
    mesh = parseStl(await tools.getArrayBuffer(card.url, { signal, maxBytes: MODEL3D_WIKIMEDIA_MAX_BYTES }));
  } else if (card.source === 'polyhaven') mesh = await polyhavenMesh(card, signal, tools);
  else throw new Error('Unknown model source.');
  signal?.throwIfAborted();
  return remember(card.id, mesh);
}

/** FNV-1a (32 bits) over `bytes`, continuing from `hash`. */
function fnv1a(bytes, hash = 0x811c9dc5) {
  let h = hash >>> 0;
  for (let index = 0; index < bytes.length; index += 1) {
    h ^= bytes[index];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** 24 hex digits that tell local files apart: SHA-256 where the page has
 *  it (a secure origin), else FNV-1a over the file's first and last 64 KB
 *  and its size (deterministic, never fails). */
async function fileFingerprint(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (typeof subtle?.digest === 'function') {
    try {
      const digest = await subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest).subarray(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch (_) { /* the fallback below */ }
  }
  const bytes = new Uint8Array(buffer);
  const span = 64 * 1024;
  const head = bytes.subarray(0, Math.min(bytes.length, span));
  const tail = bytes.subarray(Math.max(0, bytes.length - span));
  const size = String(bytes.length);
  const sizeBytes = Uint8Array.from(size, (char) => char.charCodeAt(0));
  const a = fnv1a(sizeBytes, fnv1a(tail, fnv1a(head)));
  const b = fnv1a(head, fnv1a(sizeBytes, fnv1a(tail, 0x01000193)));
  const c = fnv1a(tail, fnv1a(head, fnv1a(sizeBytes, 0x9e3779b9)));
  return [a, b, c].map((value) => value.toString(16).padStart(8, '0')).join('');
}

/** A local .glb / .stl file (a File or Blob with a name) read and parsed;
 *  its card, ready for loadModel3dMesh. */
export async function loadLocalModel3dFile(file, { signal } = {}) {
  signal?.throwIfAborted();
  if (!file || typeof file.arrayBuffer !== 'function') throw new Error('No file chosen.');
  const name = clean(file.name || 'Model', 160);
  if (Number(file.size) > LOCAL_MAX_BYTES) throw new Error('The file is too large.');
  const buffer = await file.arrayBuffer();
  signal?.throwIfAborted();
  if (buffer.byteLength > LOCAL_MAX_BYTES) throw new Error('The file is too large.');
  const magic = buffer.byteLength >= 4 ? new DataView(buffer).getUint32(0, true) : 0;
  const isGlb = magic === 0x46546c67 || /\.glb$/i.test(name);
  const mesh = isGlb ? parseGlb(buffer) : parseStl(buffer);
  const fingerprint = await fileFingerprint(buffer);
  signal?.throwIfAborted();
  const card = {
    id: `local:${name}:${fingerprint}`, source: 'local', title: name.replace(/\.(glb|stl)$/i, '') || name, url: '', format: isGlb ? 'glb' : 'stl', identifier: '',
  };
  if (mesh?.rig) card.animated = true;
  localMeshes.delete(card.id);
  localMeshes.set(card.id, mesh);
  while (localMeshes.size > MODEL3D_CACHE_MAX) localMeshes.delete(localMeshes.keys().next().value);
  return card;
}

/** Tests: the caches emptied, and how full they are. */
export function resetModel3dCaches() {
  meshCache.clear();
  localMeshes.clear();
  polyhavenCatalog = new WeakMap();
  packCatalog = new WeakMap();
}
export function model3dCacheIds() {
  return [...meshCache.keys()];
}
