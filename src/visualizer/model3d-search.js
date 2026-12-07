/**
 * 3D Overlays: finding models (the built-in forms, Internet Archive .glb
 * items, Wikimedia Commons .stl files, Poly Haven models) and loading one as
 * a mesh. Every network call goes through `deps` (getJson, getArrayBuffer;
 * lib/http.js by default), so the tests run without a network. Parsed meshes
 * are kept in a small most-recently-used cache.
 */

import { BUILTIN_3D_MODELS, buildBuiltinMesh } from './model3d-builtin.js';
import { parseGlb, parseGltfParts, parseStl } from './model3d-parser.js';

export const MODEL3D_QUICK_CHIPS = Object.freeze(['Skull', 'Cat', 'Robot', 'Ghost', 'Alien', 'Crystal', 'Statue', 'Spaceship']);
export const MODEL3D_SOURCE_LABELS = Object.freeze({
  builtin: 'Built-in', 'internet-archive': 'Internet Archive', wikimedia: 'Wikimedia', polyhaven: 'Poly Haven', local: 'Local file',
});
/** Largest download per source (bytes). */
export const MODEL3D_IA_MAX_BYTES = 10 * 1024 * 1024;
export const MODEL3D_WIKIMEDIA_MAX_BYTES = 8 * 1024 * 1024;
export const MODEL3D_POLYHAVEN_MAX_BYTES = 10 * 1024 * 1024;
/** Parsed meshes kept (by card id). */
export const MODEL3D_CACHE_MAX = 8;

const IA_FORMAT = 'GL Transmission Format Binary';
let polyhavenCatalog = new WeakMap(); // getJson -> completed asset map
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
  return out;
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
 * the next of each), each id once, hidden ids left out, at most `limit`.
 * A source that fails is skipped; when every source fails the first error
 * is thrown.
 */
export async function searchModels3d({
  sources = ['builtin'], query = '', hidden = [], limit = 24, signal, deps,
} = {}) {
  const chosen = (Array.isArray(sources) ? sources : []).filter((id) => ['builtin', 'internet-archive', 'wikimedia', 'polyhaven'].includes(id));
  const list = chosen.length ? chosen : ['builtin'];
  const needsNetwork = list.some((id) => id !== 'builtin');
  const tools = needsNetwork ? await resolveDeps(deps) : deps;
  const most = Math.max(1, Math.min(60, Number(limit) || 24));
  const runs = list.map((id) => {
    if (id === 'builtin') {
      const matched = builtinMatches(query);
      // Only the built-ins chosen and nothing matched: all of them.
      return Promise.resolve(matched.length || list.length > 1 ? matched : builtinMatches(''));
    }
    if (id === 'internet-archive') return searchInternetArchive(query, most, signal, tools);
    if (id === 'wikimedia') return searchWikimedia(query, most, signal, tools);
    return searchPolyhaven(query, most, signal, tools);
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
  if (card.source === 'builtin') return buildBuiltinMesh(card.id);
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
}
export function model3dCacheIds() {
  return [...meshCache.keys()];
}
