/**
 * One artwork boundary for every source and every view.
 *
 * Provider image URLs are catalog metadata, not display URLs.  They are
 * registered with the native backend, which performs the DNS/private-network
 * checks, and only the resulting opaque same-origin route may reach an <img>.
 */

import { getControlSession, invalidateControlSession } from './capture-client.js';
import {
  REFUSED_ASSET_TTL_MS, assetRefusedThisSession, isRefusedAssetError, registerCatalogAsset,
} from './catalog-client.js';
import { artworkInitials, initialsHue } from './initials.js';
import { isComputerItem, safeExternalUrl } from './item-model.js';
import { isRetiredSource, loadAdapter } from './sources.js';
import {
  isStationImageSource, markStationImageFailed, playlistCoverSourceFor, stationImageSourceFor, stationImageUrl,
} from './station-images.js';

export { isStationImageSource, playlistCoverSourceFor, stationImageSourceFor } from './station-images.js';

export const ARTWORK_MAX_CONCURRENT = 12;
export const ARTWORK_MAX_ATTEMPTS = 3;
export const ARTWORK_RETRY_BASE_MS = 500;
export const ARTWORK_TASK_TIMEOUT_MS = 25_000;
// The backend has a finite number of artwork relay slots.  Queue actual image
// loads as well as artwork registrations so a newly visible card is never
// drowned out by hundreds of <img> requests from a discarded view.
export const ARTWORK_IMAGE_MAX_CONCURRENT = 8;
export const ARTWORK_IMAGE_MAX_ATTEMPTS = 3;
export const ARTWORK_IMAGE_RETRY_BASE_MS = 400;
export const PLAYBACK_ARTWORK_CONCURRENCY = 1;
export const PLAYBACK_ARTWORK_IMAGE_CONCURRENCY = 2;

const LOCAL_ASSET_RELAY = /^\/api\/v1\/assets\/[A-Za-z0-9_-]{16,}$/;
const COMPUTER_ART_ROUTE = /^\/api\/v1\/computer\/art\/[A-Za-z0-9_-]+(?:\?(?:(?:size=large&)?index=[1-9][0-9]?|size=large|folder=[0-9]{1,5}))?$/;
// A picture number above 0 picks another embedded picture of the same file.
const COMPUTER_ART_INDEXED = /[?&]index=/;
/** The server's count of embedded pictures behind a file picture (sent for large and numbered pictures). */
export const COMPUTER_ART_COUNT_HEADER = 'X-WorldMedia-Art-Count';
export const COMPUTER_ART_MAX_INDEX = 31;
const MISSING_COMPUTER_ART_LIMIT = 512;
const COMPUTER_ART_CACHE_LIMIT = 2000;
let missingComputerArt = new Set();
let missingFolderArt = new Set();
const folderArtRequests = new Map();
const folderArtCache = new Map();
const computerArtBlobCache = new Map();
const computerArtInflight = new Map();
let computerBlobEpoch = 0;
let computerArtEpoch = 0;
// Moves when missing pictures are forgotten, so a late 404 is not kept.
let missingArtEpoch = 0;
const computerImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Cache ownership and card ownership are independent. A rescan or LRU
// eviction retires a URL immediately for lookups, but mounted cards (including
// lazy images still decoding) release it only when their view is disposed.
const cardUrls = new Map();

function retainCardUrl(url, signal, image) {
  if (!url || !signal || signal.aborted) return url;
  const refs = cardUrls.get(url) || { count: 0, retired: false };
  refs.count++;
  cardUrls.set(url, refs);
  signal.addEventListener('abort', () => {
    if (image?.getAttribute('src') === url) image.removeAttribute('src');
    if (--refs.count) return;
    cardUrls.delete(url);
    if (refs.retired) revokeCachedObjectUrl(url);
  }, { once: true });
  return url;
}

function revokeCachedObjectUrl(url) {
  const refs = cardUrls.get(url);
  if (refs) {
    refs.retired = true;
    return;
  }
  if (!url || typeof URL?.revokeObjectURL !== 'function') return;
  try { URL.revokeObjectURL(url); } catch (_) { /* already gone */ }
}

function ensureCachedObjectUrl(entry) {
  if (!entry.url && entry.blob && typeof URL?.createObjectURL === 'function') {
    entry.url = URL.createObjectURL(entry.blob);
  }
  return entry.url || '';
}

function rememberCachedArt(cache, key, entry) {
  const existing = cache.get(key);
  if (existing && existing !== entry) revokeCachedObjectUrl(existing.url);
  if (cache.has(key)) cache.delete(key);
  cache.set(key, entry);
  while (cache.size > COMPUTER_ART_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey);
    revokeCachedObjectUrl(oldest?.url);
  }
}

export function getComputerArtEpoch() {
  return `${computerBlobEpoch}:${computerArtEpoch}`;
}

export function clearMissingComputerArt() {
  computerBlobEpoch += 1;
  missingComputerArt = new Set();
  for (const entry of computerArtBlobCache.values()) revokeCachedObjectUrl(entry.url);
  computerArtBlobCache.clear();
  computerArtInflight.clear();
}

export function clearMissingFolderArt() {
  computerArtEpoch += 1;
  missingFolderArt = new Set();
  for (const entry of folderArtCache.values()) revokeCachedObjectUrl(entry.url);
  folderArtCache.clear();
  folderArtRequests.clear();
}

/** Forget which pictures were missing; pictures already loaded stay cached. */
export function forgetMissingComputerArt() {
  missingArtEpoch += 1;
  missingComputerArt = new Set();
  missingFolderArt = new Set();
}

export function purgeComputerArtworkCaches() {
  clearMissingComputerArt();
  clearMissingFolderArt();
  scopedArtPurges.length = 0;
}

// A rescan of one folder forgets only the pictures inside it. Each scoped
// purge is remembered so a mounted card can tell that its own picture is
// stale (computerArtToken) while every other card keeps its <img>.
const SCOPED_ART_PURGE_LIMIT = 64;
const scopedArtPurges = [];
let scopedArtPurgeSeq = 0;
const COMPUTER_ART_ENTRY = /^\/api\/v1\/computer\/art\/([A-Za-z0-9_-]+)/;

// Folder ids (path[0]) are exact; subdirectory segments below are matched
// case-insensitively to mirror Windows paths.
const normalizeFolderPath = (path) => (Array.isArray(path) && path.length
  ? [String(path[0]), ...path.slice(1).map((part) => String(part).toLowerCase())]
  : null);

function startsWithPath(path, prefix) {
  return prefix.length > 0 && prefix.length <= path.length && prefix.every((part, index) => part === path[index]);
}

function folderPathOfKey(key) {
  if (typeof key !== 'string' || !key.startsWith('[')) return null;
  try {
    const parts = JSON.parse(key);
    return Array.isArray(parts) && parts.length && parts.every((part) => typeof part === 'string')
      ? normalizeFolderPath(parts) : null;
  } catch {
    return null;
  }
}

function scopedPurgeMatches(purge, entryId, folderPath) {
  if (entryId && purge.ids.has(entryId)) return true;
  if (!folderPath) return false;
  // A rescanned folder: its own picture, the folders inside it, and the
  // folders above it (their picture can come from a file inside).
  if (purge.subtrees.some((path) => startsWithPath(path, folderPath) || startsWithPath(folderPath, path))) return true;
  // A changed file: the folder holding it and the folders above it.
  return purge.dirs.some((path) => startsWithPath(path, folderPath));
}

function scopedArtTarget(source, folderKey) {
  const entryId = COMPUTER_ART_ENTRY.exec(source || '')?.[1] || '';
  return { entryId, folderPath: folderKey ? folderPathOfKey(folderKey) : null };
}

function forgetScopedArt(cache, matches, { revoke = false, keyOf = (key) => key } = {}) {
  for (const [key, value] of [...cache.entries()]) {
    if (!matches(keyOf(key, value))) continue;
    cache.delete(key);
    if (revoke) revokeCachedObjectUrl(value?.url);
  }
}

/**
 * Forget the Computer pictures of some files and folders only.
 * `ids`: entry ids whose own picture may have changed.
 * `subtrees`: folder paths ([folderId, ...dirs]) that were rescanned.
 * `dirs`: folder paths holding a changed, added or removed file.
 */
export function purgeComputerArtworkFor({ ids = [], subtrees = [], dirs = [] } = {}) {
  const purge = {
    seq: ++scopedArtPurgeSeq,
    ids: new Set(ids),
    subtrees: subtrees.map(normalizeFolderPath).filter(Boolean),
    dirs: dirs.map(normalizeFolderPath).filter(Boolean),
  };
  if (!purge.ids.size && !purge.subtrees.length && !purge.dirs.length) return false;
  if (scopedArtPurges.length >= SCOPED_ART_PURGE_LIMIT) {
    purgeComputerArtworkCaches();
    return true;
  }
  scopedArtPurges.push(purge);
  missingArtEpoch += 1;
  const entryMatches = (source) => purge.ids.has(COMPUTER_ART_ENTRY.exec(source)?.[1] || '');
  forgetScopedArt(computerArtBlobCache, entryMatches, { revoke: true });
  forgetScopedArt(computerArtInflight, entryMatches);
  for (const key of [...missingComputerArt]) {
    if (entryMatches(key)) missingComputerArt.delete(key);
  }
  const folderMatches = (key) => {
    const { entryId, folderPath } = scopedArtTarget(key, key);
    return scopedPurgeMatches(purge, entryId, folderPath);
  };
  forgetScopedArt(folderArtCache, folderMatches, { revoke: true });
  forgetScopedArt(folderArtRequests, folderMatches);
  for (const key of [...missingFolderArt]) {
    if (folderMatches(key)) missingFolderArt.delete(key);
  }
  return true;
}

/**
 * Changes when the cached picture behind `source` (and `folderArtKey`) is
 * forgotten: by a full purge, or by a scoped purge that covers it.
 */
export function computerArtToken(source, { folderArtKey } = {}) {
  if (typeof source !== 'string' || !source) return '';
  const { entryId, folderPath } = scopedArtTarget(source, source.includes('?folder=') ? folderArtKey || source : '');
  let seq = 0;
  for (let index = scopedArtPurges.length - 1; index >= 0; index--) {
    if (scopedPurgeMatches(scopedArtPurges[index], entryId, folderPath)) {
      seq = scopedArtPurges[index].seq;
      break;
    }
  }
  return seq ? `${getComputerArtEpoch()}#${seq}` : getComputerArtEpoch();
}

function rememberComputerArtBlob(source, entry) {
  rememberCachedArt(computerArtBlobCache, source, entry);
}

function rememberFolderArt(key, entry) {
  rememberCachedArt(folderArtCache, key, entry);
}

/** Return the live cached object URL for local Computer artwork if already in memory. */
export function peekComputerArtUrl(source, { folderArtKey, signal, image } = {}) {
  const normalized = typeof source === 'string' ? source.trim() : '';
  if (!COMPUTER_ART_ROUTE.test(normalized)) return '';
  const folderKey = normalized.includes('?folder=') ? folderArtKey || normalized : '';
  if (folderKey) {
    if (missingFolderArt.has(folderKey)) return '';
    const cached = folderArtCache.get(folderKey);
    if (!cached) return '';
    rememberFolderArt(folderKey, cached);
    return retainCardUrl(ensureCachedObjectUrl(cached), signal, image);
  }
  if (missingComputerArt.has(normalized.split('?')[0])) return '';
  const cached = computerArtBlobCache.get(normalized);
  if (!cached) return '';
  rememberComputerArtBlob(normalized, cached);
  return retainCardUrl(ensureCachedObjectUrl(cached), signal, image);
}

export function computerArtSource(entryId, { large = false, folderDepth, index = 0 } = {}) {
  if (typeof entryId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(entryId)) return '';
  if (folderDepth != null) return `/api/v1/computer/art/${entryId}?folder=${folderDepth}`;
  const parts = large ? ['size=large'] : [];
  if (Number.isInteger(index) && index > 0 && index <= COMPUTER_ART_MAX_INDEX) parts.push(`index=${index}`);
  return `/api/v1/computer/art/${entryId}${parts.length ? `?${parts.join('&')}` : ''}`;
}

/** The embedded picture count in a picture answer, or 0 when the answer does not say. */
export function computerArtCountOf(response) {
  const raw = response?.headers?.get?.(COMPUTER_ART_COUNT_HEADER);
  if (typeof raw !== 'string' || !/^[0-9]{1,2}$/.test(raw.trim())) return 0;
  const count = Number(raw.trim());
  return count >= 1 && count <= COMPUTER_ART_MAX_INDEX + 1 ? count : 0;
}

function reportArtCount(onArtCount, count) {
  if (!count || typeof onArtCount !== 'function') return;
  try { onArtCount(count); } catch (_) { /* a listener never breaks the picture */ }
}

export function computerArtworkTile(doc, title) {
  const tile = doc.createElement('span');
  tile.className = 'card-thumb computer-cover';
  tile.setAttribute('aria-hidden', 'true');
  const placeholder = doc.createElement('span');
  placeholder.className = 'placeholder has-initials';
  const initials = doc.createElement('span');
  initials.className = 'ph-initials';
  initials.textContent = artworkInitials(title);
  initials.style.setProperty?.('--ph-hue', String(initialsHue(title)));
  placeholder.append(initials);
  tile.append(placeholder);
  return tile;
}

export function isArtworkRelayUrl(value) {
  return typeof value === 'string' && LOCAL_ASSET_RELAY.test(value.trim());
}

export function computerItemArtSource(item, options) {
  const computer = item?._extra?.computer;
  if (computer?.unreadable || computer?.noPicture) return '';
  if (item?.type !== 'video' && !computer?.hasCover) return '';
  const source = computerArtSource(computer?.id, options);
  return missingComputerArt.has(source.split('?')[0]) ? '' : source;
}

export function computerItemArtKey(item, source) {
  if (!source) return '';
  const computer = item?._extra?.computer;
  // The token is the epoch, plus a mark when a folder rescan forgot this picture.
  const epoch = computerArtToken(source);
  if (computer?.coverKey) return `${computer.coverKey}|${epoch}`;
  return `${source}|${computer?.artVer || ''}|${epoch}`;
}

// Decode replacements off-screen. A cancelled request never changes the
// displayed image, and the previous blob stays alive until all users swap.
export function createComputerArtworkSwap(doc, display, { loadImage = loadArtworkImage, priority, onArtCount } = {}) {
  let shown = '';
  let url = '';
  let etag = '';
  let pending;
  function replace(key, next, tag = '') {
    const previous = url;
    shown = key;
    url = next;
    etag = tag;
    display(next);
    if (previous) URL.revokeObjectURL(previous);
  }
  return {
    show(key, source) {
      if (pending?.key === key) return;
      pending?.controller.abort();
      pending = null;
      if (!source) {
        if (shown) replace('', '');
        return;
      }
      if (shown === key) return;
      const controller = new AbortController();
      const image = doc.createElement('img');
      const request = { key, controller };
      pending = request;
      let retained = '';
      let nextTag = '';
      let sameContent = false;
      loadImage(image, source, {
        priority, signal: controller.signal, requireConnected: false,
        onArtCount(count) {
          if (pending === request) onArtCount?.(key, count);
        },
        isCurrentContent(tag) {
          sameContent = Boolean(tag && url && tag === etag);
          return sameContent;
        },
        keepObjectUrl(next, tag) {
          if (pending !== request) return false;
          retained = next;
          nextTag = tag;
          return true;
        },
      }).then(() => {
        if (pending !== request) {
          if (retained) URL.revokeObjectURL(retained);
          return;
        }
        pending = null;
        if (sameContent) shown = key;
        else replace(key, retained, nextTag);
      }, () => {
        if (retained) URL.revokeObjectURL(retained);
        if (pending !== request) return;
        pending = null;
        replace('', '');
      });
    },
  };
}

/** True when an item still has an unresolved provider artwork URL (such as a
 *  playlist tvg-logo) that has not been registered or refused yet. */
function hasPendingProviderArtwork(item, now = Date.now()) {
  if (!item || typeof item !== 'object' || isArtworkRelayUrl(item.thumbnail)) return false;
  const key = lookupKey(item);
  return Boolean(key && !alreadyChecked(item, key, now));
}

/** The Computer cover, a custom station picture, relay artwork, a playlist's
 *  default cover (when the item has no own artwork), or initials. */
export function artworkSourceFor(item, options) {
  if (isComputerItem(item)) return computerItemArtSource(item, options);
  return stationImageSourceFor(item)
    || (isArtworkRelayUrl(item?.thumbnail) ? item.thumbnail.trim() : '')
    || (hasPendingProviderArtwork(item) ? '' : playlistCoverSourceFor(item));
}

/** Class on an <img> while it shows the user's own station picture. The
 *  views' styles show such a picture whole and centred (object-fit: contain)
 *  on the surface around it, never cropped and never over the initials tile.
 *  Remote artwork keeps each view's own fit. */
export const STATION_IMAGE_CLASS = 'is-station-image';

/** The class follows what an <img> actually shows: set only once a station
 *  picture has loaded into it, cleared when it starts loading something else,
 *  fails, or is emptied (waitForArtworkImage). */
function markArtworkFit(image, custom) {
  image?.classList?.toggle?.(STATION_IMAGE_CLASS, custom === true);
}

/** Canonicalize provider artwork metadata without ever attaching it to DOM. */
export function canonicalArtworkUrl(value) {
  if (typeof value !== 'string') return '';
  const candidate = value.trim();
  if (!candidate || candidate === 'null' || candidate === 'undefined') return '';
  return safeExternalUrl(candidate.startsWith('//') ? `https:${candidate}` : candidate);
}

/** Small priority queue shared by Library, Grid, Discovery, and the player. */
export function createTaskQueue(maxConcurrent = ARTWORK_MAX_CONCURRENT) {
  const limit = Math.max(1, Number(maxConcurrent) || 1);
  let currentLimit = limit;
  const pending = [];
  let active = 0;
  let sequence = 0;

  const drain = () => {
      while (active < currentLimit && pending.length > 0) {
        const job = pending.shift();
        job.signal?.removeEventListener('abort', job.cancel);
        active += 1;
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          drain();
        });
    }
  };

  return {
    setLimit(value) {
      currentLimit = Math.max(1, Math.min(limit, Number(value) || 1));
      drain();
    },
    enqueue(task, priority = 0, opts = {}) {
      return new Promise((resolve, reject) => {
        const signal = opts?.signal;
        let job;
        const cancel = () => {
          const index = pending.indexOf(job);
          if (index < 0) return;
          pending.splice(index, 1);
          signal?.removeEventListener('abort', cancel);
          reject(artworkAbortError(signal?.reason));
        };
        if (signal?.aborted) {
          reject(artworkAbortError(signal.reason));
          return;
        }
        job = {
          task,
          priority: Number(priority) || 0,
          sequence: sequence++,
          resolve,
          reject,
          signal,
          cancel,
        };
        signal?.addEventListener('abort', cancel, { once: true });
        pending.push(job);
        pending.sort((a, b) => b.priority - a.priority || a.sequence - b.sequence);
        drain();
      });
    },
    get activeCount() { return active; },
    get pendingCount() { return pending.length; },
    get limit() { return currentLimit; },
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryArtworkLookup(task, opts = {}) {
  const attempts = Math.max(1, Number(opts.attempts || ARTWORK_MAX_ATTEMPTS));
  const baseMs = Math.max(0, Number(opts.baseMs ?? ARTWORK_RETRY_BASE_MS));
  const sleep = opts.sleep || delay;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await task(attempt);
    } catch (error) {
      lastError = error;
      const status = Number(error?.status || 0);
      const transient = error?.name !== 'AbortError'
        && (status === 0 || status === 408 || status === 429 || status >= 500);
      if (!transient) throw error;
      if (attempt + 1 < attempts) await sleep(baseMs * (2 ** attempt));
    }
  }
  throw lastError;
}

const artworkQueue = createTaskQueue();
const artworkImageQueue = createTaskQueue(ARTWORK_IMAGE_MAX_CONCURRENT);
// Local user station pictures and Computer album covers read straight over
// loopback; keep them on their own fast queues so slow remote logos or
// playback-start throttling never delay them.
const stationImageQueue = createTaskQueue(6);
const computerArtQueue = createTaskQueue(8);
const rawArtwork = new WeakMap();
const artworkChecked = new WeakMap();
const heldRefusals = new WeakMap(); // item -> address refused for a while only
const itemArtworkGen = new WeakMap();

/** Clear a dead or expired relay URL so the item can re-register its canonical artwork. */
export function invalidateExpiredArtwork(item) {
  if (!item || typeof item !== 'object') return false;
  if (!isArtworkRelayUrl(item.thumbnail)) return false;
  item.thumbnail = '';
  artworkChecked.delete(item);
  heldRefusals.delete(item);
  if (item.source && item.id) {
    artworkRequests.delete(`${item.source}\u0000${item.id}`);
  }
  return true;
}

/** Exported only for lifecycle assertions and the Library's session state. */
export const artworkRequests = new Map();

/** Keep visible artwork moving slowly while active media owns network priority. */
export function setArtworkPlaybackPriority(active) {
  artworkQueue.setLimit(active ? PLAYBACK_ARTWORK_CONCURRENCY : ARTWORK_MAX_CONCURRENT);
  artworkImageQueue.setLimit(
    active ? PLAYBACK_ARTWORK_IMAGE_CONCURRENCY : ARTWORK_IMAGE_MAX_CONCURRENT,
  );
}

function artworkAbortError(reason = 'Artwork resolution cancelled') {
  if (reason?.name === 'AbortError' || reason?.name === 'TimeoutError') return reason;
  if (typeof DOMException === 'function') return new DOMException(String(reason), 'AbortError');
  const error = new Error(String(reason));
  error.name = 'AbortError';
  return error;
}

function imageLoadError(message = 'Artwork image could not load.') {
  const error = new Error(message);
  error.name = 'ArtworkImageError';
  return error;
}

function waitForArtworkImage(image, source, signal, requireConnected = true, timeoutMs = 20_000, custom = false) {
  return new Promise((resolve, reject) => {
    if (!image || typeof image.addEventListener !== 'function') {
      reject(imageLoadError('Artwork image target is unavailable.'));
      return;
    }
    if (requireConnected && !image.isConnected) {
      reject(artworkAbortError('Artwork target left the view.'));
      return;
    }

    let settled = false;
    let timer;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.removeEventListener('load', onLoad);
      image.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(image);
    };
    // Only while this load still owns the element (its src) does it touch the
    // station-picture class; a newer load replaces the src first.
    const onLoad = () => {
      if (image.getAttribute('src') !== source) return;
      if (image.naturalWidth > 0) {
        markArtworkFit(image, custom);
        finish();
      } else {
        markArtworkFit(image, false);
        finish(imageLoadError('Artwork image decoded without pixels.'));
      }
    };
    const onError = () => {
      if (image.getAttribute('src') !== source) return;
      markArtworkFit(image, false);
      finish(imageLoadError());
    };
    const onAbort = () => {
      if (image.getAttribute('src') === source) {
        image.removeAttribute('src');
        markArtworkFit(image, false);
      }
      finish(artworkAbortError(signal?.reason));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    image.addEventListener('load', onLoad);
    image.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      finish(imageLoadError('Artwork image timed out.'));
      if (image.getAttribute('src') === source) {
        image.removeAttribute('src');
        markArtworkFit(image, false);
      }
    }, Math.max(1, Number(timeoutMs) || 20_000));
    // Not a station picture on screen until this one has loaded.
    markArtworkFit(image, false);
    image.src = source;
    // Cached images can complete before the browser dispatches a new event.
    queueMicrotask(() => {
      if (image.getAttribute('src') === source && image.complete) onLoad();
    });
  });
}

/**
 * Set a relay-backed image source through the shared bounded queue.
 * The caller owns the element and can abort its view scope at any time.
 */
export async function loadArtworkImage(image, relayUrl, opts = {}) {
  const source = typeof relayUrl === 'string' ? relayUrl.trim() : '';
  if (isStationImageSource(source)) return loadStationArtwork(image, source, opts);
  if (COMPUTER_ART_ROUTE.test(source)) return loadComputerArtwork(image, source, opts);
  if (!isArtworkRelayUrl(source)) {
    throw imageLoadError('Artwork image source is not an opaque relay URL.');
  }
  const attempts = Math.max(1, Number(opts.attempts ?? ARTWORK_IMAGE_MAX_ATTEMPTS));
  const baseMs = Math.max(0, Number(opts.baseMs ?? ARTWORK_IMAGE_RETRY_BASE_MS));
  const signal = opts.signal;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (signal?.aborted) throw artworkAbortError(signal.reason);
    try {
      return await artworkImageQueue.enqueue(
        () => waitForArtworkImage(image, source, signal, opts.requireConnected !== false, opts.imageTimeoutMs),
        opts.priority || 0,
        { signal },
      );
    } catch (error) {
      lastError = error;
      if (error?.name === 'AbortError' || signal?.aborted || attempt + 1 >= attempts) break;
      await delay(baseMs * (2 ** attempt));
    }
  }
  throw lastError || imageLoadError();
}

async function fetchComputerArtwork(source, fetchImpl, signal, folderKey) {
  const epoch = folderKey ? computerArtEpoch : computerBlobEpoch;
  const missEpoch = missingArtEpoch;
  const misses = folderKey ? missingFolderArt : missingComputerArt;
  const key = folderKey || source.split('?')[0];
  if (misses.has(key)) throw imageLoadError();
  const { token } = await getControlSession({ fetchImpl, signal });
  signal?.throwIfAborted();
  const response = await fetchImpl(source, {
    signal, credentials: 'same-origin', cache: 'no-cache',
    headers: { 'X-WorldMedia-Token': token },
  });
  if (response.status === 404 && epoch === (folderKey ? computerArtEpoch : computerBlobEpoch)
      && missEpoch === missingArtEpoch && !misses.has(key) && (folderKey || !COMPUTER_ART_INDEXED.test(source))) {
    if (!folderKey && misses.size === MISSING_COMPUTER_ART_LIMIT) misses.delete(misses.values().next().value);
    misses.add(key);
  }
  if (!response.ok) {
    if (response.status === 403) {
      const payload = await response.json().catch(() => null);
      if (payload?.error?.code === 'INVALID_TOKEN') invalidateControlSession(token);
    }
    await response.body?.cancel().catch(() => {});
    const err = imageLoadError();
    err.status = response.status;
    throw err;
  }
  return response;
}

function fetchFolderArtwork(source, fetchImpl, key) {
  if (folderArtCache.has(key)) {
    const cached = folderArtCache.get(key);
    rememberFolderArt(key, cached);
    return Promise.resolve(cached);
  }
  if (!folderArtRequests.has(key)) {
    const epoch = computerArtEpoch;
    // Tiles and the songs header keep the same folder key across library updates.
    const request = fetchComputerArtwork(source, fetchImpl, AbortSignal.timeout(60_000), key)
      .then(async (response) => {
        const etag = response.headers.get('ETag');
        const blob = await response.blob();
        if (!computerImageTypes.has(blob.type.split(';', 1)[0]) || !blob.size) throw imageLoadError();
        const cached = { etag, blob, url: '' };
        // A scoped purge drops this request; its late answer must not come back.
        if (epoch === computerArtEpoch && folderArtRequests.get(key) === request) rememberFolderArt(key, cached);
        return cached;
      })
      .finally(() => {
        if (folderArtRequests.get(key) === request) folderArtRequests.delete(key);
      });
    request.catch(() => {});
    if (epoch === computerArtEpoch) folderArtRequests.set(key, request);
    return request;
  }
  return folderArtRequests.get(key);
}

async function applyComputerArtBlob(image, cached, {
  cache, cacheKey, reuseObjectUrl, createUrl, revokeUrl,
  signal, requireConnected, imageTimeoutMs, keepObjectUrl,
}) {
  if (reuseObjectUrl && cache?.get(cacheKey) === cached) {
    const url = retainCardUrl(ensureCachedObjectUrl(cached), signal, image);
    if (url) {
      return waitForArtworkImage(image, url, signal, requireConnected !== false, imageTimeoutMs);
    }
  }
  const url = createUrl(cached.blob);
  let kept = false;
  try {
    const loaded = await waitForArtworkImage(image, url, signal, requireConnected !== false, imageTimeoutMs);
    kept = keepObjectUrl?.(url, cached.etag) === true;
    // A fetch invalidated or evicted before it completed still has a caller.
    if (!kept && reuseObjectUrl && signal && !signal.aborted) {
      retainCardUrl(url, signal, image);
      revokeCachedObjectUrl(url);
      kept = true;
    }
    return loaded;
  } finally {
    if (!kept) revokeUrl(url);
  }
}

async function loadComputerArtwork(image, source, {
  signal, priority, fetchImpl = globalThis.fetch,
  createUrl = URL.createObjectURL, revokeUrl = URL.revokeObjectURL,
  requireConnected, imageTimeoutMs, keepObjectUrl, isCurrentContent, folderArtKey, onArtCount,
}) {
  const folderKey = source.includes('?folder=') ? folderArtKey || source : '';
  if (folderKey ? missingFolderArt.has(folderKey) : missingComputerArt.has(source.split('?')[0])) throw imageLoadError();
  // Now Playing passes isCurrentContent. It still shares this cache, so coming
  // back to a track can show the arrows from the saved count without a new request.
  const useMemoryCache = !folderKey && fetchImpl === globalThis.fetch;
  const reuseObjectUrl = !keepObjectUrl && !isCurrentContent
    && createUrl === URL.createObjectURL && revokeUrl === URL.revokeObjectURL;
  const applyOpts = {
    reuseObjectUrl, createUrl, revokeUrl, signal, requireConnected, imageTimeoutMs, keepObjectUrl,
  };
  if (folderKey && folderArtCache.has(folderKey)) {
    const cached = folderArtCache.get(folderKey);
    rememberFolderArt(folderKey, cached);
    signal?.throwIfAborted();
    return applyComputerArtBlob(image, cached, { ...applyOpts, cache: folderArtCache, cacheKey: folderKey });
  }
  if (useMemoryCache && computerArtBlobCache.has(source)) {
    const cached = computerArtBlobCache.get(source);
    const cachedType = cached?.blob?.type?.split(';', 1)[0];
    if (!computerImageTypes.has(cachedType) || !cached?.blob?.size) {
      computerArtBlobCache.delete(source);
      revokeCachedObjectUrl(cached?.url);
    } else {
      rememberComputerArtBlob(source, cached);
      signal?.throwIfAborted();
      // Before any wait, so a cache hit restores the arrows even if the picture is already showing.
      reportArtCount(onArtCount, cached.count);
      if (isCurrentContent?.(cached.etag)) return image;
      return applyComputerArtBlob(image, cached, { ...applyOpts, cache: computerArtBlobCache, cacheKey: source });
    }
  }
  return computerArtQueue.enqueue(async () => {
    signal?.throwIfAborted();
    let cached;
    let cache = null;
    let cacheKey = '';
    if (folderKey) {
      cached = await fetchFolderArtwork(source, fetchImpl, folderKey);
      cache = folderArtCache;
      cacheKey = folderKey;
    } else if (useMemoryCache) {
      cache = computerArtBlobCache;
      cacheKey = source;
      if (computerArtBlobCache.has(source)) {
        cached = computerArtBlobCache.get(source);
        rememberComputerArtBlob(source, cached);
      } else {
        let entry = computerArtInflight.get(source);
        if (entry?.controller?.signal?.aborted) {
          computerArtInflight.delete(source);
          entry = null;
        }
        if (!entry) {
          const blobEpoch = computerBlobEpoch;
          const controller = new AbortController();
          const fetchSignal = typeof AbortSignal.any === 'function'
            ? AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)])
            : controller.signal;
          const fetchWithRetry = async () => {
            try {
              return await fetchComputerArtwork(source, fetchImpl, fetchSignal);
            } catch (error) {
              if (error?.status === 503 && !fetchSignal.aborted) {
                await delay(600);
                fetchSignal.throwIfAborted();
                return fetchComputerArtwork(source, fetchImpl, fetchSignal);
              }
              throw error;
            }
          };
          const promise = fetchWithRetry()
            .then(async (response) => {
              const tag = response.headers.get('ETag');
              const count = computerArtCountOf(response);
              const data = await response.blob();
              if (!computerImageTypes.has(data.type.split(';', 1)[0]) || !data.size) throw imageLoadError();
              const item = { blob: data, etag: tag, url: '', count };
              if (blobEpoch === computerBlobEpoch && computerArtInflight.get(source) === entry) {
                rememberComputerArtBlob(source, item);
              }
              return item;
            })
            .finally(() => {
              if (computerArtInflight.get(source)?.promise === promise) computerArtInflight.delete(source);
            });
          promise.catch(() => {});
          entry = { promise, controller, waiters: 0 };
          computerArtInflight.set(source, entry);
        }
        cached = await raceSharedRequest(entry, signal);
      }
    } else {
      const response = await fetchComputerArtwork(source, fetchImpl, signal);
      const etag = response.headers.get('ETag');
      const count = computerArtCountOf(response);
      reportArtCount(onArtCount, count);
      if (isCurrentContent?.(etag)) {
        await response.body?.cancel().catch(() => {});
        return image;
      }
      const blob = await response.blob();
      cached = { blob, etag, url: '', count };
    }
    signal?.throwIfAborted();
    if (!computerImageTypes.has(cached.blob.type.split(';', 1)[0]) || !cached.blob.size) throw imageLoadError();
    if (!folderKey && cache) reportArtCount(onArtCount, cached.count);
    // The bytes already on screen are this answer: keep them, and keep the count.
    if (!folderKey && isCurrentContent?.(cached.etag)) return image;
    return applyComputerArtBlob(image, cached, { ...applyOpts, cache, cacheKey });
  }, priority, { signal });
}

/** A custom station picture: fetched once (with the session token) and shown
 *  through its object URL, in the same bounded image queue. One try: a
 *  picture that fails is marked failed so its item falls back to its own
 *  artwork, never to a broken image. */
async function loadStationArtwork(image, source, opts = {}) {
  const signal = opts.signal;
  try {
    return await stationImageQueue.enqueue(async () => {
      // The view's signal stops the wait (and the shared fetch, once no view
      // wants it), so a view that is gone starts no further request or retry.
      const url = await stationImageUrl(source, { fetchImpl: opts.fetchImpl, createUrl: opts.createUrl, signal });
      if (signal?.aborted) throw artworkAbortError(signal.reason);
      return waitForArtworkImage(image, url, signal, opts.requireConnected !== false, opts.imageTimeoutMs, true);
    }, opts.priority || 0, { signal });
  } catch (error) {
    if (error?.name !== 'AbortError' && !signal?.aborted) markStationImageFailed(source);
    throw error;
  }
}

async function runArtworkTask(task, opts = {}) {
  const timeoutMs = Math.max(0, Number(opts.taskTimeoutMs ?? ARTWORK_TASK_TIMEOUT_MS));
  const controller = new AbortController();
  const external = opts.signal;
  const onExternalAbort = () => controller.abort(artworkAbortError(external.reason));
  if (external?.aborted) onExternalAbort();
  else external?.addEventListener('abort', onExternalAbort, { once: true });

  let timer = null;
  let rejectCancellation;
  const cancellation = new Promise((_, reject) => { rejectCancellation = reject; });
  const onAbort = () => rejectCancellation(artworkAbortError(controller.signal.reason));
  if (controller.signal.aborted) onAbort();
  else controller.signal.addEventListener('abort', onAbort, { once: true });
  if (timeoutMs > 0) {
    timer = (opts.setTimer || setTimeout)(() => {
      const error = typeof DOMException === 'function'
        ? new DOMException(`Artwork resolution timed out after ${timeoutMs} ms`, 'TimeoutError')
        : Object.assign(new Error(`Artwork resolution timed out after ${timeoutMs} ms`), { name: 'TimeoutError' });
      controller.abort(error);
    }, timeoutMs);
  }
  try {
    return await Promise.race([Promise.resolve().then(() => task(controller.signal)), cancellation]);
  } finally {
    if (timer != null) (opts.clearTimer || clearTimeout)(timer);
    controller.signal.removeEventListener('abort', onAbort);
    external?.removeEventListener('abort', onExternalAbort);
  }
}

/** Return a provider artwork URL held in-flight while `item.thumbnail` is blanked. */
export function pendingProviderArtwork(item) {
  return (item && typeof item === 'object' ? rawArtwork.get(item) : '') || '';
}

function captureProviderArtwork(item) {
  if (!item || typeof item !== 'object') return '';
  if (isArtworkRelayUrl(item.thumbnail)) return '';
  const candidate = canonicalArtworkUrl(item.thumbnail);
  if (item.thumbnail) item.thumbnail = '';
  if (candidate) rawArtwork.set(item, candidate);
  return candidate || rawArtwork.get(item) || canonicalArtworkUrl(item._extra?.artworkUrl);
}

function lookupKey(item) {
  if (isArtworkRelayUrl(item?.thumbnail)) return item.thumbnail.trim();
  return rawArtwork.get(item)
    || canonicalArtworkUrl(item?.thumbnail)
    || canonicalArtworkUrl(item?._extra?.artworkUrl)
    || '';
}

/** True when the item was already checked for this artwork key. A check that
 *  ended in a refusal held only for a while (catalog-client.js
 *  REFUSED_ASSET_TTL_MS) counts until that refusal runs out; then the item is
 *  asked about again at its next render or lookup. */
function alreadyChecked(item, key, now) {
  if (artworkChecked.get(item) !== key) return false;
  const refusedUrl = heldRefusals.get(item);
  if (refusedUrl === undefined || assetRefusedThisSession(refusedUrl, now)) return true;
  heldRefusals.delete(item);
  artworkChecked.delete(item);
  return false;
}

/** `now` (ms) is for tests. */
export function artworkNeedsResolution(item, now = Date.now()) {
  if (!item || typeof item !== 'object' || !item.id || !item.source) return false;
  if (isArtworkRelayUrl(item.thumbnail)) return false;
  const key = lookupKey(item);
  return !alreadyChecked(item, key, now);
}

function storeResolvedArtwork(item, relayUrl, canonicalUrl = '') {
  item.thumbnail = relayUrl;
  rawArtwork.delete(item);
  if (canonicalUrl) {
    item._extra = {
      ...(item._extra && typeof item._extra === 'object' && !Array.isArray(item._extra)
        ? item._extra : {}),
      artworkUrl: canonicalUrl,
      needsArtwork: false,
    };
  } else if (item._extra && typeof item._extra === 'object') {
    item._extra.needsArtwork = false;
  }
  artworkChecked.set(item, relayUrl);
  heldRefusals.delete(item);
  return item;
}

async function registerProviderArtwork(item, url, opts) {
  const registerAssetImpl = opts.registerAssetImpl || registerCatalogAsset;
  let registration;
  try {
    registration = await retryArtworkLookup(() => registerAssetImpl({
      url,
      sourceId: item.source,
      itemId: item.id,
    }, opts.now ? { signal: opts.signal, now: opts.now } : { signal: opts.signal }), opts.retry);
  } catch (error) {
    // Keep the address of a refusal that only holds for a while, so the item
    // can ask again once it has run out.
    if (isRefusedAssetError(error) && Number.isFinite(REFUSED_ASSET_TTL_MS[error.code])) {
      return { relayUrl: '', canonicalUrl: '', heldRefusal: url };
    }
    throw error;
  }
  const relayUrl = typeof registration?.relay_url === 'string'
    ? registration.relay_url.trim() : '';
  if (!isArtworkRelayUrl(relayUrl)) {
    throw new TypeError('Artwork relay returned an invalid same-origin route.');
  }
  return { relayUrl, canonicalUrl: url };
}

/** An address the app refuses (catalog-client.js remembers it) means "no
 *  artwork": the initials tile, not an error to report on every view. A
 *  refusal that only holds for a while comes back as `heldRefusal`. */
async function performResolution(item, candidate, opts) {
  try {
    return await resolveArtworkOnce(item, candidate, opts);
  } catch (error) {
    if (isRefusedAssetError(error)) return { relayUrl: '', canonicalUrl: '' };
    throw error;
  }
}

async function resolveArtworkOnce(item, candidate, opts) {
  if (candidate) return registerProviderArtwork(item, candidate, opts);
  // A removed source has no adapter to ask. Artwork the item already carries
  // was registered above like any other; without it, the initials tile shows.
  if (isRetiredSource(item.source)) return { relayUrl: '', canonicalUrl: '' };

  const loadAdapterImpl = opts.loadAdapterImpl || loadAdapter;
  const adapter = await loadAdapterImpl(item.source);
  if (typeof adapter.resolveArtwork !== 'function') return { relayUrl: '', canonicalUrl: '' };

  await retryArtworkLookup(() => adapter.resolveArtwork(item, { signal: opts.signal }), opts.retry);
  if (isArtworkRelayUrl(item.thumbnail)) {
    return {
      relayUrl: item.thumbnail.trim(),
      canonicalUrl: canonicalArtworkUrl(item._extra?.artworkUrl),
    };
  }

  const resolvedCandidate = canonicalArtworkUrl(item.thumbnail)
    || canonicalArtworkUrl(item._extra?.artworkUrl);
  if (item.thumbnail) item.thumbnail = '';
  if (!resolvedCandidate) return { relayUrl: '', canonicalUrl: '' };
  rawArtwork.set(item, resolvedCandidate);
  return registerProviderArtwork(item, resolvedCandidate, opts);
}

function raceSharedRequest(entry, signal) {
  if (signal?.aborted) return Promise.reject(artworkAbortError(signal.reason));
  entry.waiters += 1;
  return new Promise((resolve, reject) => {
    let done = false;
    const onAbort = () => {
      if (done) return;
      done = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (entry.waiters === 0) entry.controller.abort(artworkAbortError(signal.reason));
      reject(artworkAbortError(signal.reason));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    entry.promise.then((value) => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      entry.waiters = Math.max(0, entry.waiters - 1);
      resolve(value);
    }, (error) => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      entry.waiters = Math.max(0, entry.waiters - 1);
      reject(error);
    });
  });
}

/**
 * Resolve artwork without blocking media playback or view rendering.
 * Concurrent consumers of the same source/item share one bounded request
 * with ref-counted cancellation so leaving one view never cancels another.
 */
export async function resolveArtworkRelay(item, opts = {}) {
  if (!item || typeof item !== 'object' || isComputerItem(item)) return item;
  if (isArtworkRelayUrl(item.thumbnail)) return item;
  if (!item.id || !item.source) {
    if (item.thumbnail) item.thumbnail = '';
    return item;
  }

  const candidate = captureProviderArtwork(item);
  const currentKey = candidate || lookupKey(item);
  if (alreadyChecked(item, currentKey, (opts.now || Date.now)())) return item;

  const myGen = (itemArtworkGen.get(item) || 0) + 1;
  itemArtworkGen.set(item, myGen);

  const scope = `${item.source}\u0000${item.id}`;
  let entry = artworkRequests.get(scope);
  if (entry?.controller?.signal?.aborted) {
    artworkRequests.delete(scope);
    entry = null;
  }
  if (!entry || entry.lookupKey !== currentKey) {
    const workItem = item;
    const sharedController = new AbortController();
    const sharedOpts = { ...opts, signal: sharedController.signal };
    const promise = artworkQueue.enqueue(
      () => runArtworkTask(
        (signal) => performResolution(workItem, candidate, { ...sharedOpts, signal }),
        sharedOpts,
      ),
      opts.priority || 0,
      { signal: sharedController.signal },
    ).finally(() => {
      if (artworkRequests.get(scope)?.promise === promise) artworkRequests.delete(scope);
    });
    entry = { lookupKey: currentKey, promise, controller: sharedController, waiters: 0 };
    artworkRequests.set(scope, entry);
  }

  const result = await raceSharedRequest(entry, opts.signal);
  // A newer resolution for this item superseded ours: never clobber it.
  if (itemArtworkGen.get(item) !== myGen) return item;
  if (result.relayUrl) return storeResolvedArtwork(item, result.relayUrl, result.canonicalUrl);
  item.thumbnail = '';
  if (result.heldRefusal) {
    // The initials tile for now; the address is kept for a later try.
    rawArtwork.set(item, result.heldRefusal);
    heldRefusals.set(item, result.heldRefusal);
  } else {
    rawArtwork.delete(item);
    heldRefusals.delete(item);
  }
  artworkChecked.set(item, lookupKey(item));
  return item;
}
