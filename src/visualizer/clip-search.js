/**
 * Clip Scenes: finding short video clips to draw (clip-controller.js).
 *
 * searchClips asks the chosen sources (one or several, at once) for videos and
 * turns what they answer into small clip cards:
 *   { id, source, title, url, identifier, thumb, rawItem }
 * (rawItem is the adapter's own item, kept only in memory to resolve the
 * stream; the rest is what My Clips saves). resolveClipStream turns a card
 * into a same-origin URL a muted <video> can play and the WebGL renderer can
 * read: external files go through the app's media relay (registerMedia),
 * files on this computer through the Computer route (openComputerMedia).
 * Only MP4, M4V and WebM files are used: the embedded browser cannot be
 * relied on for the rest, and streams (HLS, DASH) are not clips.
 *
 * Everything outside this file comes through `deps`, so the tests need no
 * network.
 */

import { controlRequest, expireMedia, registerMedia } from '../lib/capture-client.js';
import {
  computerHlsToken, computerMediaToken, loadComputerLibrary, openComputerMedia,
  releaseComputerHls, releaseComputerMedia,
} from '../lib/computer-client.js';
import { loadAdapter } from '../lib/sources.js';
import { VISUALIZER_CLIP_SOURCE_IDS } from '../lib/visualizer-settings.js';

export { CLIP_QUICK_CHIPS, CLIP_SOURCE_CHOICES, CLIP_SOURCE_LABELS, compactClip } from './clip-cards.js';
/** The sources 'all' asks at once (PeerTube only when chosen: it is slow
 *  and mostly answers with streams; local sources only when chosen, so personal
 *  files never turn up under All sources). */
export const CLIP_ALL_SOURCES = Object.freeze(['internet-archive', 'nasa', 'wikimedia']);
/** What each source is asked for when the search box is empty. */
export const CLIP_DEFAULT_QUERIES = Object.freeze({
  'internet-archive': '',
  nasa: 'earth space rocket',
  wikimedia: 'animation dance',
  peertube: 'animation',
});
const PLAYABLE_EXTS = Object.freeze(['mp4', 'm4v', 'webm']);
const FOLDER_MEDIA = /^\/api\/v1\/clips\/media\/([0-9a-f]{64})$/;
const BUILTIN_MEDIA = /^\/api\/v1\/clips-packs\/media\/([0-9a-f]{64})$/;
const ID_MAX = 180;
const TITLE_MAX = 160;

function extensionOf(url) {
  const clean = String(url || '').split('#')[0].split('?')[0];
  const leaf = clean.slice(clean.lastIndexOf('/') + 1);
  const dot = leaf.lastIndexOf('.');
  return dot < 0 ? '' : leaf.slice(dot + 1).toLowerCase();
}

/** A URL a muted <video> can play as a clip: an MP4, M4V or WebM file, or a
 *  file served by a local media route. Ogg, AVI, MKV, MPEG, HLS and DASH are
 *  refused. */
export function isPlayableClipUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  if (computerMediaToken(url) || FOLDER_MEDIA.test(url) || BUILTIN_MEDIA.test(url)) return true;
  if (!/^https?:\/\//i.test(url)) return false;
  return PLAYABLE_EXTS.includes(extensionOf(url));
}

const abortError = () => (typeof DOMException === 'function'
  ? new DOMException('Aborted', 'AbortError')
  : Object.assign(new Error('Aborted'), { name: 'AbortError' }));

function text(value, most) {
  return typeof value === 'string' ? value.trim().slice(0, most) : '';
}

/** A clip card from an adapter's item, or null (not a video, id too long). */
export function clipFromItem(item, source) {
  if (!item || typeof item !== 'object') return null;
  const id = text(item.id, 400);
  if (!id || id.length > ID_MAX) return null;
  if (item.type && item.type !== 'video') return null;
  if (item.delivery === 'live' || (item.stream_kind && item.stream_kind !== 'video')) return null;
  const direct = isPlayableClipUrl(item.stream_url) ? item.stream_url : '';
  let identifier = '';
  if (source === 'internet-archive') identifier = text(item._extra?.identifier, 200);
  else if (source === 'nasa') identifier = text(item._extra?.manifestUrl, 201) || id.replace(/^nasa:/, '');
  else if (source === 'peertube') identifier = text(item._extra?.watchUrl || item.source_url, 200);
  return {
    id,
    source,
    title: text(item.title, TITLE_MAX) || id,
    url: direct.length <= 1024 ? direct : '',
    identifier,
    thumb: text(item.thumbnail, 1024),
    rawItem: item,
  };
}

/** A clip card from a Computer library entry, or null (not an MP4, M4V or
 *  WebM video, or not matching `query`). */
export function clipFromComputerEntry(entry, query = '') {
  if (!entry || typeof entry !== 'object' || entry.error) return null;
  const rel = text(entry.rel || entry.path, 1024);
  if (!PLAYABLE_EXTS.includes(extensionOf(rel))) return null;
  if (entry.kind && entry.kind !== 'video') return null;
  const entryId = text(String(entry.id ?? ''), 170);
  if (!entryId) return null;
  const leaf = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  const title = text(entry.title, TITLE_MAX) || leaf || entryId;
  const needle = String(query || '').trim().toLowerCase();
  if (needle) {
    const hay = `${title}\n${rel}\n${entry.folder || ''}`.toLowerCase();
    if (!needle.split(/\s+/).every((word) => hay.includes(word))) return null;
  }
  return {
    id: `computer:${entryId}`, source: 'computer', title, url: '', identifier: entryId, thumb: '', rawItem: entry,
  };
}

export const loadClipManifest = ({ signal } = {}) => controlRequest('/api/v1/clips/manifest', { signal });

export const loadBuiltinClipManifest = ({ signal } = {}) => controlRequest('/api/v1/clips-packs/manifest', { signal });

function openBuiltinMedia(id, options) {
  return controlRequest('/api/v1/clips-packs/play', { ...options, method: 'POST', body: { id }, ownConnection: true });
}

export function releaseBuiltinMedia(token) {
  return controlRequest('/api/v1/clips-packs/release', {
    method: 'POST', body: { token }, keepalive: true, ownConnection: true,
  });
}

function openFolderMedia(id, options) {
  return controlRequest('/api/v1/clips/play', { ...options, method: 'POST', body: { id }, ownConnection: true });
}

export function releaseFolderMedia(token) {
  return controlRequest('/api/v1/clips/release', {
    method: 'POST', body: { token }, keepalive: true, ownConnection: true,
  });
}

function folderClips(manifest, folder, query, source) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const entry of manifest.clips) {
    if (folder && entry.folder?.toLowerCase() !== folder.toLowerCase()) continue;
    const { file, title } = entry;
    if (!file || !PLAYABLE_EXTS.includes(extensionOf(file))) continue;
    const id = source + ':' + file;
    if (entry.id !== (source === 'builtin' ? file : id)) continue;
    if (words.length) {
      const fields = [title, entry.folder, file, ...(entry.tags || [])].join('\n').toLowerCase();
      if (!words.every((word) => fields.includes(word))) continue;
    }
    out.push({ id, source, title: title || file, url: '', identifier: file, thumb: '', rawItem: entry });
  }
  if (!query) shuffleInPlace(out);
  return out;
}

function withDefaults(deps = {}) {
  return {
    loadAdapter,
    loadComputerLibrary,
    loadClipManifest,
    loadBuiltinClipManifest,
    openBuiltinMedia,
    releaseBuiltinMedia,
    openFolderMedia,
    releaseFolderMedia,
    openComputerMedia,
    registerMedia,
    expireMedia,
    releaseComputerHls,
    releaseComputerMedia,
    ...deps,
  };
}

/** One source's clips (an array of cards; throws on failure). */
async function searchOne(source, query, limit, signal, deps, folder) {
  if (source === 'folder' || source === 'builtin') {
    const load = source === 'builtin' ? deps.loadBuiltinClipManifest : deps.loadClipManifest;
    return folderClips(await load({ signal }), folder, query, source);
  }
  if (source === 'computer') {
    const { items } = await deps.loadComputerLibrary(undefined, { signal });
    const out = [];
    for (const entry of items) {
      const clip = clipFromComputerEntry(entry, query);
      if (clip) out.push(clip);
    }
    // A different handful each time when nothing was searched for.
    if (!query) shuffleInPlace(out);
    return out.slice(0, limit);
  }
  const adapter = await deps.loadAdapter(source);
  signal?.throwIfAborted?.();
  let items = [];
  if (source === 'internet-archive') {
    if (query) {
      items = await adapter.search(query, { type: 'video', limit, signal });
    } else {
      const lists = await Promise.allSettled(['prelinger', 'classic_cartoons'].map((collection) => adapter.browse({
        collection, type: 'video', limit, signal,
      })));
      items = interleave(lists.map((result) => (result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : [])));
      if (!items.length && lists.every((result) => result.status === 'rejected')) throw lists[0].reason;
    }
  } else if (source === 'wikimedia') {
    items = await adapter.search(query || CLIP_DEFAULT_QUERIES.wikimedia, {
      type: 'video', filetype: 'video', limit, signal,
    });
  } else {
    items = await adapter.search(query || CLIP_DEFAULT_QUERIES[source] || 'animation', { type: 'video', limit, signal });
  }
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const clip = clipFromItem(item, source);
    if (!clip) continue;
    // A file whose address is already known must be one a clip can use
    // (Wikimedia's .ogv files are left out here).
    if (item.stream_url && !item._extra?.needsResolve && !clip.url && source === 'wikimedia') continue;
    out.push(clip);
  }
  return out;
}

function shuffleInPlace(list, random = Math.random) {
  for (let index = list.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [list[index], list[other]] = [list[other], list[index]];
  }
  return list;
}

/** Round-robin: the first of each list, then the second of each, ... */
function interleave(lists) {
  const out = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let at = 0; at < longest; at += 1) {
    for (const list of lists) if (at < list.length) out.push(list[at]);
  }
  return out;
}

/** The sources to ask: `sources` (a list of VISUALIZER_CLIP_SOURCE_IDS,
 *  each once) when given, else the single `source` ('all' or one id); none
 *  left: CLIP_ALL_SOURCES. */
export function clipSearchSources(sources, source = 'all') {
  let wanted = [];
  if (Array.isArray(sources)) wanted = VISUALIZER_CLIP_SOURCE_IDS.filter((id) => sources.includes(id));
  else if (VISUALIZER_CLIP_SOURCE_IDS.includes(source)) wanted = [source];
  return wanted.length ? wanted : CLIP_ALL_SOURCES.slice();
}

/**
 * Clips from `sources` (several at once) or the legacy `source` ('all' or
 * one of VISUALIZER_CLIP_SOURCES) for `query`, leaving out every id in
 * `hidden`; at most `limit`. The sources are asked at once and their answers
 * interleaved; a source that fails is left out (the search fails only when
 * every source did).
 */
export async function searchClips({
  sources: chosen, source = 'all', query = '', folder = '', hidden = [], limit = 24, signal, deps,
} = {}) {
  const tools = withDefaults(deps);
  const q = String(query || '').trim().slice(0, 120);
  const most = Math.max(1, Math.min(60, Number(limit) || 24));
  const sources = clipSearchSources(chosen, source);
  if (signal?.aborted) throw abortError();
  const results = await Promise.allSettled(sources.map((id) => searchOne(id, q, most, signal, tools, folder)));
  if (signal?.aborted) throw abortError();
  const lists = results.map((result) => (result.status === 'fulfilled' ? result.value : []));
  if (results.every((result) => result.status === 'rejected')) {
    throw results[0].reason instanceof Error ? results[0].reason : new Error('The clip search failed.');
  }
  const skip = new Set(Array.isArray(hidden) ? hidden : []);
  const seen = new Set();
  const out = [];
  for (const clip of interleave(lists)) {
    if (out.length >= most) break;
    if (skip.has(clip.id) || seen.has(clip.id)) continue;
    seen.add(clip.id);
    out.push(clip);
  }
  return out;
}

/** The adapter item a saved clip (no rawItem) stands for. */
function itemForClip(clip) {
  const base = {
    id: clip.id, source: clip.source, title: clip.title, type: 'video', stream_kind: 'video', delivery: 'on-demand', stream_url: '', _extra: {},
  };
  if (clip.source === 'internet-archive') {
    const identifier = clip.identifier || clip.id.replace(/^internet-archive:/, '');
    return { ...base, _extra: { identifier, needsResolve: true } };
  }
  if (clip.source === 'nasa') {
    const nasaId = clip.id.replace(/^nasa:/, '');
    const savedManifest = clip.identifier?.replace(/^http:/, 'https:');
    const manifestUrl = savedManifest?.startsWith('https://images-assets.nasa.gov/') && savedManifest.length <= 200
      ? savedManifest : `https://images-assets.nasa.gov/video/${encodeURIComponent(nasaId)}/collection.json`;
    return {
      ...base,
      _extra: { manifestUrl, mediaType: 'video', needsResolve: true },
    };
  }
  if (clip.source === 'peertube') {
    const uuid = clip.id.slice(clip.id.lastIndexOf(':') + 1);
    return { ...base, source_url: clip.identifier, _extra: { uuid, watchUrl: clip.identifier, needsResolve: true } };
  }
  return { ...base, stream_url: clip.url || '' };
}

/** A copy of an adapter item that resolving may change freely. */
function copyItem(item) {
  return { ...item, _extra: item._extra && typeof item._extra === 'object' ? { ...item._extra } : {} };
}

/**
 * A same-origin URL for clip `clip`: { url, sameOrigin: true, mediaId,
 * computerToken, folderToken, builtinToken }. The relay id or the local media token is
 * what must be given back when the clip is done with (clip-decks.js).
 * Throws an Error with a plain message when the clip has no MP4 or WebM
 * file, or the relay cannot be reached.
 */
export async function resolveClipStream(clip, { signal, deps } = {}) {
  const tools = withDefaults(deps);
  if (!clip || !clip.id || !clip.source) throw new Error('This clip cannot be played.');
  // An allocation POST that was sent must return its token so a canceled deck
  // can release it. Check cancellation before sending it, including after
  // the control session is acquired.
  const allocation = { beforeSend: () => signal?.throwIfAborted() };
  signal?.throwIfAborted();
  if (clip.source === 'folder' || clip.source === 'builtin') {
    const builtin = clip.source === 'builtin';
    const open = builtin ? tools.openBuiltinMedia : tools.openFolderMedia;
    const release = builtin ? tools.releaseBuiltinMedia : tools.releaseFolderMedia;
    const id = builtin ? clip.id.replace(/^builtin:/, '') : clip.id;
    const url = (await open(id, allocation))?.url;
    const token = typeof url === 'string' && (builtin ? BUILTIN_MEDIA : FOLDER_MEDIA).exec(url)?.[1];
    if (signal?.aborted || !token) {
      if (token) void release(token).catch(() => {});
      signal?.throwIfAborted();
      throw new Error('This file cannot be played as a clip.');
    }
    return { url, sameOrigin: true, mediaId: null, computerToken: null, [builtin ? 'builtinToken' : 'folderToken']: token };
  }
  if (clip.source === 'computer') {
    const opened = await tools.openComputerMedia(clip.identifier || clip.id.replace(/^computer:/, ''), allocation);
    const url = opened?.url;
    const token = computerMediaToken(url);
    const hls = computerHlsToken(url);
    if (signal?.aborted || !token || opened.hls || (opened.entry?.kind ?? opened.kind) !== 'video') {
      if (hls) void tools.releaseComputerHls(hls).catch(() => {});
      if (token) void tools.releaseComputerMedia(token).catch(() => {});
      signal?.throwIfAborted();
      throw new Error('This file cannot be played as a clip.');
    }
    return {
      url, sameOrigin: true, mediaId: null, computerToken: token,
    };
  }
  let resolved = copyItem(clip.rawItem || itemForClip(clip));
  let streamUrl = clip.source !== 'peertube' && /^https?:\/\//i.test(clip.url) && isPlayableClipUrl(clip.url)
    ? clip.url : '';
  if (!streamUrl) {
    const adapter = await tools.loadAdapter(clip.source);
    signal?.throwIfAborted();
    if (typeof adapter?.resolveStream === 'function') {
      resolved = (await adapter.resolveStream(resolved, { signal, videoExtensions: PLAYABLE_EXTS })) || resolved;
    }
    if (resolved.type === 'video' && resolved.delivery !== 'live') {
      const extraFiles = Array.isArray(resolved._extra?.fileUrls) ? resolved._extra.fileUrls : [];
      streamUrl = [resolved.stream_url, resolved.download_url, ...extraFiles].find((url) =>
        /^https?:\/\//i.test(url) && isPlayableClipUrl(url)) || '';
    }
  }
  if (signal?.aborted) throw abortError();
  if (!streamUrl) throw new Error('No MP4 or WebM file was found for this clip.');
  let relay;
  try {
    relay = await tools.registerMedia({
      ...resolved,
      id: clip.id,
      source: clip.source,
      type: 'video',
      stream_kind: 'video',
      delivery: 'on-demand',
      stream_url: streamUrl,
      title: clip.title,
    }, allocation);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('The app\'s media relay is not available right now.');
  }
  if (signal?.aborted || !relay?.media_id || !relay.relay_url?.startsWith('/api/v1/media/')) {
    if (relay?.media_id) void tools.expireMedia(relay.media_id, 0, { keepalive: true, ownConnection: true }).catch(() => {});
    signal?.throwIfAborted();
    throw new Error('The app\'s media relay is not available right now.');
  }
  return {
    url: relay.relay_url, sameOrigin: true, mediaId: relay.media_id || null, computerToken: null, streamUrl,
  };
}
