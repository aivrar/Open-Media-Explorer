/** Fast, bounded connection selection for live media with alternate streams. */

import { expireMedia, registerMedia } from './capture-client.js';
import { detectStreamKind, safeExternalUrl, sanitizeCaptureHeaders } from './item-model.js';
import { rankStreams } from './best-stream.js';
import { stationStreamAddresses, stationStreamSource } from './station-stream-addresses.js';

export const MAX_MEDIA_CANDIDATES = 8;
// HLS registration can require a master manifest, a child manifest, and a
// live segment from a slow origin. Eight seconds canceled healthy streams
// before that chain completed, so leave enough room for the initial probe.
export const MEDIA_PROBE_TIMEOUT_MS = 15_000;
export const MEDIA_PROBE_CONCURRENCY = 2;
const EMPTY_HLS_WAIT_MS = 12_000;
const HLS_POLL_MS = 1_000;
// With "Pick the best stream", the preferred stream of each pair is started
// alone and has this long to deliver before the next listed stream starts
// too; from then on whichever delivers first plays. If the preferred one
// fails outright, the next starts at once. (Proposed value.)
export const BEST_STREAM_HEAD_START_MS = 6_000;
// Ordered station backup streams: the main stream starts alone and gets this
// long before the next backup joins in parallel; each additional pending
// backup joins after another head-start interval up to BACKUP_RACE_CONCURRENCY.
// An immediate failure launches the next backup at once.
export const BACKUP_STREAM_HEAD_START_MS = 3_000;
export const BACKUP_RACE_CONCURRENCY = 3;

export const MEDIA_REGISTRY_FULL = 'MEDIA_REGISTRY_FULL';
export const MEDIA_REGISTRY_FULL_MESSAGE = "The app's stream relay is full. Restart the app to clear it.";

/** Distinct error codes carried by the underlying candidate failures. */
export function underlyingErrorCodes(errors) {
  const codes = [];
  for (const error of Array.isArray(errors) ? errors : []) {
    const code = typeof error?.code === 'string' ? error.code : '';
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

export class MediaConnectionError extends Error {
  constructor(message, { attempts = 0, errors = [], code = 'MEDIA_CANDIDATES_UNAVAILABLE' } = {}) {
    super(message);
    this.name = 'MediaConnectionError';
    this.code = code;
    this.attempts = attempts;
    this.errors = errors;
    this.codes = underlyingErrorCodes(errors);
    // A full relay registry does not clear by retrying; only a restart does.
    this.retryable = code !== MEDIA_REGISTRY_FULL;
  }
}

const HOST_NOT_FOUND = 'MEDIA_HOST_NOT_FOUND';
const DNS_FAILED = 'MEDIA_DNS_FAILED';

/**
 * A plain sentence for a start that failed because the stream's host name
 * could not be found: every failed stream said its host does not exist
 * (`MEDIA_HOST_NOT_FOUND`) or that the name could not be looked up
 * (`MEDIA_DNS_FAILED`). '' for any other failure, which keeps its own text.
 */
export function hostLookupFailureMessage(error, item = null) {
  const nested = Array.isArray(error?.errors) && error.errors.length ? error.errors : [error];
  const codes = nested.map((entry) => (typeof entry?.code === 'string' ? entry.code : ''));
  if (!codes.every((code) => code === HOST_NOT_FOUND || code === DNS_FAILED)) return '';
  if (codes.includes(DNS_FAILED)) {
    return "This stream's address could not be looked up. Check your internet connection, then press Play to retry.";
  }
  const kind = item?.type === 'radio' || item?.type === 'tv'
    ? 'station'
    : (Array.isArray(item?.tags) && item.tags.includes('podcast') ? 'episode' : 'item');
  return `This ${kind}'s address does not exist. Press Play to retry.`;
}

function abortError(reason = null) {
  if (reason?.name === 'AbortError') return reason;
  if (typeof DOMException === 'function') {
    return new DOMException(String(reason?.message || reason || 'Aborted'), 'AbortError');
  }
  const error = new Error(String(reason?.message || reason || 'Aborted'));
  error.name = 'AbortError';
  return error;
}

function normalizedCandidate(value, item) {
  const url = safeExternalUrl(value?.url || value?.stream_url);
  if (!url) return null;
  let kind = value?.kind || value?.stream_kind;
  if (!['audio', 'video', 'hls', 'dash'].includes(kind)) {
    kind = detectStreamKind(new URL(url).pathname, item?.type === 'radio' || item?.type === 'audio' ? 'audio' : 'video');
  }
  if (kind === 'audio' && (item?.type === 'tv' || item?.type === 'video')) kind = 'video';
  const candidate = {
    url,
    kind,
    headers: sanitizeCaptureHeaders(value?.headers || value?.capture_headers),
  };
  // What the directory says about the stream, for "Pick the best stream".
  if (typeof value?.quality === 'string' && value.quality) candidate.quality = value.quality.slice(0, 32);
  const bitrate = Number(value?.bitrate);
  if (Number.isFinite(bitrate) && bitrate > 0) candidate.bitrate = Math.round(bitrate);
  if (typeof value?.codec === 'string' && value.codec) candidate.codec = value.codec.slice(0, 12);
  // A stream verified by Auto: it must still end on https after redirects.
  if (value?.requireHttps === true && /^https:/i.test(url)) candidate.requireHttps = true;
  return candidate;
}

function candidateKey(candidate) {
  return JSON.stringify([candidate.url, candidate.kind, candidate.headers]);
}

// The stream each item last played (by item id), kept apart from the item
// so that playback never changes an item's own address, which is what a
// favourite saves. A few items at most; the oldest goes first.
const MAX_PLAYED_STREAMS = 16;
const playedStreams = new Map();

/** The stream item `itemOrId` last connected to ({ url, kind, headers,
 *  bitrate?, codec?, quality? }), or null. */
export function playedStream(itemOrId) {
  const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
  return (id && playedStreams.get(id)?.candidate) || null;
}

/** The streams to try for an item, in order. By default: the stream it
 *  plays now first, then its own stream and the source's alternates (a
 *  recording takes this, so it records what plays). `preferBest: false`
 *  (the setting is off): its own stream, then the alternates.
 *  `preferBest: true`: the same streams plus `extraStreams` (other
 *  directory entries of the same station), best first (best-stream.js);
 *  the item's own stream always keeps a place within the limit.
 *  Explicit station addresses always keep their order. */
export function streamCandidatesForItem(item, {
  preferBest, extraStreams = [], addresses,
} = {}) {
  // An active connection supplies its own item and address snapshot.
  if (!addresses) {
    item = stationStreamSource(item);
    addresses = stationStreamAddresses(item);
  }
  const extra = item?._extra || {};
  const last = preferBest === undefined ? playedStreams.get(item?.id) : null;
  // An edit can be changed or removed since the last playback.
  const played = last && last.addressSignature === JSON.stringify(addresses) ? last.candidate : null;
  const original = {
    url: item?.stream_url,
    kind: item?.stream_kind,
    headers: item?.capture_headers,
    quality: extra.quality,
    bitrate: extra.bitrate,
    codec: extra.codec,
  };
  const main = addresses.main ? { url: addresses.main } : original;
  const alternates = addresses.ordered
    ? addresses.backups.map((url) => ({ url }))
    : [...(Array.isArray(extra.streamCandidates) ? extra.streamCandidates : []),
      ...(preferBest === true && Array.isArray(extraStreams) ? extraStreams : [])];
  const values = [...(played ? [played] : []), main, ...alternates];
  const own = normalizedCandidate(main, item);
  const seen = new Set();
  const candidates = [];
  for (const value of values) {
    const candidate = normalizedCandidate(value, item);
    if (!candidate) continue;
    const key = addresses.ordered ? candidate.url : candidateKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(candidate);
  }
  if (addresses.ordered || preferBest !== true) return candidates.slice(0, MAX_MEDIA_CANDIDATES);
  const ranked = rankStreams(candidates);
  const ownKey = own ? candidateKey(own) : '';
  const ownAt = ranked.findIndex((candidate) => candidateKey(candidate) === ownKey);
  if (ownAt < MAX_MEDIA_CANDIDATES) return ranked.slice(0, MAX_MEDIA_CANDIDATES);
  return [...ranked.slice(0, MAX_MEDIA_CANDIDATES - 1), ranked[ownAt]];
}

/** Remember the stream `item` connected to (playedStream). The item itself
 *  is left as it is. */
export function applyStreamCandidate(item, candidate, addresses = stationStreamAddresses(item)) {
  if (!item?.id || !candidate?.url) return item;
  playedStreams.delete(item.id);
  playedStreams.set(item.id, {
    candidate: Object.freeze({ ...candidate, headers: Object.freeze({ ...candidate.headers }) }),
    addressSignature: JSON.stringify(addresses),
  });
  while (playedStreams.size > MAX_PLAYED_STREAMS) playedStreams.delete(playedStreams.keys().next().value);
  return item;
}

async function relayError(response) {
  let code = 'MEDIA_RELAY_STATUS';
  try {
    const envelope = await response.clone().json();
    if (envelope?.error?.code) code = envelope.error.code;
  } catch (_) { /* upstream status/body is intentionally not exposed */ }
  const error = new Error(`Media relay returned HTTP ${response.status}.`);
  error.code = code;
  error.status = Number(response.status || 0);
  error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
  return error;
}

async function fetchProbe(url, range, { fetchImpl, signal }) {
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { Range: range },
    // Same-origin relay routes use opaque URL tokens (never cookies); omitting
    // credentials keeps live TV startup probes out of the browser's six-slot
    // catalogue/artwork connection pool.
    credentials: 'omit',
    cache: 'no-store',
    signal,
  });
  if (!response?.ok) throw await relayError(response || { status: 0, clone: () => ({ json: async () => ({}) }) });
  return response;
}

function firstHlsAttributeResource(text) {
  const attribute = String(text || '').match(/\bURI\s*=\s*"([^"\r\n]+)"/i)
    || String(text || '').match(/\bURI\s*=\s*([^,\s]+)/i);
  return attribute?.[1] || '';
}

function localRelayResource(value) {
  if (typeof value !== 'string') return '';
  const candidate = value.trim().replaceAll('&amp;', '&');
  if (/^\/api\/v1\/(?:media|dash)\/[A-Za-z0-9_-]{8,}/.test(candidate)) return candidate;
  return '';
}

function waitForPlaylistPoll(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal.reason));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal.reason));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isKnownEmptyHls(header, tags, response, contentType) {
  if (header !== '#EXTM3U' || response.status === 206) return false;
  if (!contentType.includes('mpegurl') && !contentType.startsWith('text/')) return false;
  if (tags.length === 0) return true;
  // The relay sends Content-Length for a full playlist. A sparse response
  // with only timing tags and no declared length is inconclusive.
  if (tags.every((tag) => /^#EXT-X-(?:TARGETDURATION:|ENDLIST$)/i.test(tag))) {
    return Number(response.headers?.get?.('content-length')) > 0;
  }
  return tags.some((tag) => /^#EXT-X-(?:KEY|MAP|MEDIA-SEQUENCE|PART|PART-INF|PLAYLIST-TYPE|PRELOAD-HINT|SERVER-CONTROL|VERSION):/i.test(tag));
}

async function probeHls(relayUrl, options, depth = 0) {
  let current = relayUrl;
  let emptySince = null;
  for (; depth < 4;) {
    const response = await fetchProbe(current, 'bytes=0-', options);
    const contentType = response.headers?.get?.('content-type')?.toLowerCase() || '';
    if (depth > 0 && !contentType.includes('mpegurl')) {
      try { await response.body?.cancel?.(); } catch (_) {}
      return true;
    }
    const text = await response.text();
    if (!/^\s*#EXTM3U\b/m.test(text)) {
      const error = new Error('Media relay did not return a valid HLS playlist.');
      error.code = 'INVALID_HLS_MANIFEST';
      throw error;
    }
    const lines = String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const tags = lines.filter((line) => /^#EXT/i.test(line) && line !== '#EXTM3U');
    const variantTags = tags.filter((tag) => /^#EXT-X-(?:STREAM-INF|MEDIA|I-FRAME-STREAM-INF|IMAGE-STREAM-INF)\s*:/i.test(tag));
    const isMaster = variantTags.length > 0;
    const ended = tags.some((tag) => /^#EXT-X-ENDLIST$/i.test(tag));
    const media = lines.flatMap((line) => {
      if (!line.startsWith('#')) return [line];
      if (!isMaster && !ended && /^#EXT-X-PART:/i.test(line)) {
        const part = firstHlsAttributeResource(line);
        if (part) return [part];
      }
      return [];
    });
    if (!isMaster && !media.length && typeof text === 'string'
        && isKnownEmptyHls(lines[0], tags, response, contentType)) {
      if (emptySince === null) {
        emptySince = Date.now();
        options.onEmptyPlaylist?.();
      }
      const remaining = EMPTY_HLS_WAIT_MS - (Date.now() - emptySince);
      if (remaining <= 0) {
        const error = new Error('The HLS playlist did not provide any media.');
        error.code = 'EMPTY_HLS_MANIFEST';
        throw error;
      }
      await waitForPlaylistPoll(Math.min(HLS_POLL_MS, remaining), options.signal);
      continue;
    }
    const resources = media.map(localRelayResource).filter(Boolean);
    if (!isMaster && resources.length) {
      // Short live playlists commonly evict their oldest fragment while the
      // master/child manifests are being fetched. Probe the newest fragment,
      // which is also the fragment a fresh player can still retrieve.
      let lastError = null;
      for (const resource of resources.slice(-3).reverse()) {
        try {
          const segment = await fetchProbe(resource, 'bytes=0-', options);
          try { await segment.body?.cancel?.(); } catch (_) {}
          return true;
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          lastError = error;
        }
      }
      throw lastError || new Error('No HLS media segment was reachable.');
    }
    if (isMaster && resources.length > 1) {
      // A master playlist may list a broken or overloaded variant first; try
      // up to three distinct variants before giving up on the channel.
      let lastError = null;
      for (const variantUrl of resources.slice(0, 3)) {
        try {
          return await probeHls(variantUrl, options, depth + 1);
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          lastError = error;
        }
      }
      throw lastError || new Error('No HLS variant was reachable.');
    }
    const variant = variantTags.map((tag) => localRelayResource(firstHlsAttributeResource(tag))).find(Boolean);
    const next = resources[0] || variant || localRelayResource(firstHlsAttributeResource(text));
    if (!next) return true;
    current = next;
    emptySince = null;
    depth++;
  }
  return true;
}

const plainAudioRelays = new WeakSet();

export async function probeMediaRelay(relay, candidate, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new TypeError('fetch is unavailable');
  if (!relay?.relay_url) throw new TypeError('Media relay URL is missing');
  if (candidate.kind === 'hls') return probeHls(relay.relay_url, { ...options, fetchImpl });
  const response = await fetchProbe(
    relay.relay_url,
    candidate.kind === 'dash' ? 'bytes=0-' : 'bytes=0-0',
    { fetchImpl, signal: options.signal },
  );
  const contentType = response.headers?.get?.('content-type') || '';
  if (candidate.kind === 'video' && /^audio\/(?:mpeg|mp3|aacp?|flac|wav)(?:\s*;|$)/i.test(contentType)) {
    plainAudioRelays.add(relay);
  }
  try { await response.body?.cancel?.(); } catch (_) {}
  return true;
}

// Relays whose stream answered a test request before playback (a single
// plain stream gets no test request: registering it only looks up its name).
const probedRelays = new WeakSet();

/** True when `relay`'s stream answered a test request while connecting. */
export function relayWasProbed(relay) {
  return Boolean(relay && typeof relay === 'object' && probedRelays.has(relay));
}

async function connectCandidate(item, candidate, index, options, shouldProbe) {
  const controller = options.controller;
  const onAbort = () => controller.abort(abortError(options.signal?.reason));
  if (options.signal?.aborted) onAbort();
  else options.signal?.addEventListener('abort', onAbort, { once: true });
  const setTimer = options.setTimer || setTimeout;
  const clearTimer = options.clearTimer || clearTimeout;
  const timeOut = () => controller.abort(abortError('Media connection timed out.'));
  const deadline = Date.now() + options.timeoutMs;
  let timer = setTimer(timeOut, options.timeoutMs);
  let allowanceUsed = false;
  const onEmptyPlaylist = () => {
    if (allowanceUsed) return;
    allowanceUsed = true;
    // Registration and the first manifest fetch can take most of the usual
    // connection limit. Give an empty live playlist its own polling window.
    const remaining = deadline - Date.now();
    const pollBudget = EMPTY_HLS_WAIT_MS + HLS_POLL_MS;
    if (remaining >= pollBudget) return;
    clearTimer(timer);
    timer = setTimer(timeOut, pollBudget);
  };
  let relay = null;
  try {
    const candidateItem = {
      ...item,
      stream_url: candidate.url,
      stream_kind: candidate.kind,
      capture_headers: { ...candidate.headers },
      require_https: candidate.requireHttps === true,
    };
    // The abort signal is not given to the POST: a request that was already
    // sent must resolve so its relay can be expired, never dropped.
    // Custom implementations (tests) may honor the signal; they still get the
    // late-reply expiry below if they ignore it.
    const registerOptions = {
      fetchImpl: options.fetchImpl,
      beforeSend: () => controller.signal.throwIfAborted(),
    };
    if (options.registerImpl !== registerMedia) registerOptions.signal = controller.signal;
    const registering = options.registerImpl(candidateItem, registerOptions);
    const expireLate = (late) => {
      if (late?.media_id) {
        options.expireImpl(late.media_id, 0, { fetchImpl: options.fetchImpl }).catch(() => {});
      }
    };
    let onRegisterAbort;
    const aborted = new Promise((_, reject) => {
      onRegisterAbort = () => reject(controller.signal.reason || abortError());
      if (controller.signal.aborted) onRegisterAbort();
      else controller.signal.addEventListener('abort', onRegisterAbort, { once: true });
    });
    aborted.catch(() => {});
    try {
      relay = await Promise.race([registering, aborted]);
    } catch (error) {
      if (controller.signal.aborted) {
        registering.then(expireLate, () => {});
      }
      throw error;
    } finally {
      controller.signal.removeEventListener('abort', onRegisterAbort);
    }
    if (controller.signal.aborted) {
      throw controller.signal.reason || abortError();
    }
    const possibleAudioBackup = options.tvBackup && detectStreamKind(new URL(candidate.url).pathname, 'video') === 'audio';
    if (shouldProbe || possibleAudioBackup) {
      try {
        await options.probeImpl(relay, candidate, {
          fetchImpl: options.fetchImpl,
          signal: controller.signal,
          onEmptyPlaylist,
        });
        if (relay && typeof relay === 'object') probedRelays.add(relay);
      } catch (error) {
        // A lone backup can still play as video if its format could not be confirmed.
        if (shouldProbe || options.signal?.aborted) throw error;
      }
    }
    // A TV backup can use the audio element once the relay confirms plain audio.
    const playable = options.tvBackup && plainAudioRelays.has(relay)
      ? { ...candidate, kind: 'audio' }
      : candidate;
    return { relay, candidate: playable, index };
  } catch (error) {
    if (!relay && error && typeof error === 'object') error.mediaRegistrationFailed = true;
    if (relay?.media_id) {
      options.expireImpl(relay.media_id, 0, { fetchImpl: options.fetchImpl }).catch(() => {});
    }
    throw error;
  } finally {
    clearTimer(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

function firstSuccessful(entries) {
  return new Promise((resolve, reject) => {
    const errors = new Array(entries.length);
    let remaining = entries.length;
    let finished = false;
    entries.forEach((entry, index) => {
      entry.promise.then((result) => {
        if (finished) {
          entry.expire(result);
          return;
        }
        finished = true;
        for (const other of entries) {
          if (other !== entry) other.controller.abort(abortError('Another stream connected first.'));
        }
        resolve(result);
      }, (error) => {
        errors[index] = error;
        remaining -= 1;
        if (!finished && remaining === 0) reject(errors);
      });
    });
  });
}

function raceStaggered(candidates, {
  concurrency, headStartMs, signal, setTimer, clearTimer, startCandidate, expireResult,
}) {
  return new Promise((resolve, reject) => {
    const errors = new Array(candidates.length);
    const active = new Set();
    let nextIndex = 0;
    let failedCount = 0;
    let finished = false;
    let staggerTimer = null;

    const clearStagger = () => {
      if (staggerTimer !== null) {
        clearTimer(staggerTimer);
        staggerTimer = null;
      }
    };
    const cleanup = () => {
      clearStagger();
      signal?.removeEventListener?.('abort', onCallerAbort);
    };
    const abortOthers = (reason, exclude = null) => {
      for (const entry of active) {
        if (entry === exclude) continue;
        entry.abortedByRace = true;
        entry.controller.abort(reason);
      }
    };
    const onCallerAbort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      const reason = abortError(signal.reason);
      abortOthers(reason);
      reject(reason);
    };
    if (signal?.aborted) {
      reject(abortError(signal.reason));
      return;
    }
    signal?.addEventListener?.('abort', onCallerAbort, { once: true });

    const scheduleNext = () => {
      if (finished || nextIndex >= candidates.length || active.size >= concurrency) return;
      if (active.size === 0 || headStartMs <= 0) {
        launchNext();
        return;
      }
      if (staggerTimer === null) {
        staggerTimer = setTimer(() => {
          staggerTimer = null;
          if (!finished) launchNext();
        }, headStartMs);
      }
    };

    const launchNext = () => {
      while (!finished && nextIndex < candidates.length && active.size < concurrency) {
        const index = nextIndex++;
        const candidate = candidates[index];
        const controller = new AbortController();
        const entry = { index, candidate, controller, abortedByRace: false };
        active.add(entry);
        const promise = startCandidate(candidate, index, controller, () => finished || entry.abortedByRace);
        promise.then((result) => {
          active.delete(entry);
          if (finished) {
            expireResult(result);
            return;
          }
          finished = true;
          cleanup();
          abortOthers(abortError('Another stream connected first.'), entry);
          resolve(result);
        }, (error) => {
          active.delete(entry);
          if (finished) return;
          errors[index] = error;
          failedCount += 1;
          if (failedCount === candidates.length) {
            finished = true;
            cleanup();
            reject(errors);
            return;
          }
          clearStagger();
          if (nextIndex < candidates.length && active.size < concurrency) {
            launchNext();
          } else {
            scheduleNext();
          }
        });
        if (headStartMs > 0) {
          scheduleNext();
          break;
        }
      }
    };

    launchNext();
  });
}

function isTransientSingleRetry(error) {
  if (!error || error.name === 'AbortError') return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (code === MEDIA_REGISTRY_FULL || code === HOST_NOT_FOUND || code === 'INVALID_HLS_MANIFEST'
      || code === 'EMPTY_HLS_MANIFEST') return false;
  return error.retryable === true;
}

/** Register and verify the first reachable candidate. Explicit station addresses
 *  start in order with a staggered parallel race so a hanging primary does not
 *  block backups. Directory candidates can race in pairs, with a head start for
 *  the better stream when `preferBest` is enabled. */
export async function connectMediaRelay(item, options = {}) {
  if (!options.addresses) item = stationStreamSource(item);
  const directUrl = safeExternalUrl(options.directStreamUrl);
  const savedAddresses = options.addresses ?? stationStreamAddresses(item);
  const addresses = directUrl ? { main: directUrl, backups: [], ordered: true } : savedAddresses;
  const preferBest = !addresses.ordered && options.preferBest === true;
  const mainUrl = safeExternalUrl(savedAddresses.main || item?.stream_url);
  const headStartMs = addresses.ordered
    ? Math.max(0, Number(options.headStartMs ?? BACKUP_STREAM_HEAD_START_MS) || 0)
    : (preferBest
      ? Math.max(0, Number(options.headStartMs ?? BEST_STREAM_HEAD_START_MS) || 0)
      : 0);
  // `skipUrls`: streams that already connected for this start and did not
  // play (start-failover.js); the rest keep their order.
  const skip = new Set(Array.isArray(options.skipUrls) ? options.skipUrls : []);
  const allCandidates = streamCandidatesForItem(item, {
    preferBest: directUrl ? false : options.preferBest,
    extraStreams: directUrl ? [] : options.extraStreams,
    addresses,
  });
  const candidates = allCandidates.filter(candidate => !skip.has(candidate.url));
  const failed = new Set(allCandidates.map(candidate => candidate.url).filter(url => skip.has(url)));
  let lastReportedUrl = '';
  function report(candidate, state) {
    if (!addresses.ordered || !options.onStatus || options.signal?.aborted) return;
    if (state === 'failed') failed.add(candidate.url);
    else failed.delete(candidate.url);
    lastReportedUrl = candidate.url;
    options.onStatus({ itemId: item.id, index: allCandidates.indexOf(candidate) + 1, total: allCandidates.length,
      url: candidate.url, state, failedUrls: [...failed] });
  }
  async function attempt(candidate, index, controller, tvBackup, shouldProbe, isAbortedByRace = () => false) {
    report(candidate, 'trying');
    try {
      return await connectCandidate(item, candidate, index, { ...settings, controller, tvBackup }, shouldProbe);
    } catch (error) {
      if (!isAbortedByRace()) report(candidate, 'failed');
      throw error;
    }
  }
  if (!candidates.length) {
    throw new MediaConnectionError('This item has no valid media stream.', { attempts: 0 });
  }
  const settings = {
    fetchImpl: options.fetchImpl || globalThis.fetch,
    signal: options.signal,
    timeoutMs: Math.max(1_000, Number(options.timeoutMs || MEDIA_PROBE_TIMEOUT_MS)),
    setTimer: options.setTimer,
    clearTimer: options.clearTimer,
    registerImpl: options.registerImpl || registerMedia,
    expireImpl: options.expireImpl || expireMedia,
    probeImpl: options.probeImpl || probeMediaRelay,
  };
  const errors = [];
  const maxConcurrency = addresses.ordered ? BACKUP_RACE_CONCURRENCY : MEDIA_PROBE_CONCURRENCY;
  const concurrency = Math.max(1, Math.min(
    Number(options.concurrency || maxConcurrency),
    maxConcurrency,
  ));
  if (addresses.ordered) {
    try {
      const winner = await raceStaggered(candidates, {
        concurrency,
        headStartMs,
        signal: settings.signal,
        setTimer: settings.setTimer || setTimeout,
        clearTimer: settings.clearTimer || clearTimeout,
        startCandidate: (candidate, index, controller, isAbortedByRace) => {
          const tvBackup = item?.type === 'tv' && candidate.kind === 'video' && candidate.url !== mainUrl;
          const shouldProbe = candidate.kind === 'hls' || candidate.kind === 'dash' || candidates.length > 1;
          options.onAttempt?.(candidate.url);
          return attempt(candidate, index, controller, tvBackup, shouldProbe, isAbortedByRace);
        },
        expireResult: (result) => {
          if (result?.relay?.media_id) {
            settings.expireImpl(result.relay.media_id, 0, { fetchImpl: settings.fetchImpl }).catch(() => {});
          }
        },
      });
      const winnerSource = candidates[winner.index];
      if (winnerSource && lastReportedUrl !== winnerSource.url) report(winnerSource, 'trying');
      applyStreamCandidate(item, winner.candidate, savedAddresses);
      return winner.relay;
    } catch (raceError) {
      if (settings.signal?.aborted) throw abortError(settings.signal.reason);
      if (Array.isArray(raceError)) errors.push(...raceError);
      else throw raceError;
    }
  } else {
    for (let offset = 0; offset < candidates.length; offset += concurrency) {
      if (settings.signal?.aborted) throw abortError(settings.signal.reason);
      const batch = candidates.slice(offset, offset + concurrency);
      // The head start: the later streams of the batch wait for the timer, an
      // outright failure of the first, or the caller giving up.
      let releaseLater = () => {};
      const later = new Promise((resolve) => { releaseLater = resolve; });
      const setTimer = settings.setTimer || setTimeout;
      const clearTimer = settings.clearTimer || clearTimeout;
      const headTimer = headStartMs > 0 && batch.length > 1 ? setTimer(() => releaseLater(), headStartMs) : null;
      const onCallerAbort = () => releaseLater();
      if (headTimer !== null) settings.signal?.addEventListener?.('abort', onCallerAbort, { once: true });
      const entries = batch.map((candidate, batchIndex) => {
        const controller = new AbortController();
        const index = offset + batchIndex;
        const tvBackup = item?.type === 'tv' && candidate.kind === 'video' && candidate.url !== mainUrl;
        const shouldProbe = candidate.kind === 'hls' || candidate.kind === 'dash' || candidates.length > 1;
        const entry = { controller };
        const begin = () => {
          options.onAttempt?.(candidate.url);
          return attempt(candidate, index, controller, tvBackup, shouldProbe);
        };
        if (headTimer === null || batchIndex === 0) {
          entry.promise = begin();
          if (headTimer !== null) entry.promise.catch(() => releaseLater());
        } else {
          // Never started when the preferred stream already won.
          entry.promise = later.then(() => {
            if (controller.signal.aborted) throw abortError(controller.signal.reason);
            return begin();
          });
        }
        entry.expire = (result) => {
          if (result?.relay?.media_id) {
            settings.expireImpl(result.relay.media_id, 0, { fetchImpl: settings.fetchImpl }).catch(() => {});
          }
        };
        return entry;
      });
      try {
        const winner = await firstSuccessful(entries);
        applyStreamCandidate(item, winner.candidate, addresses);
        return winner.relay;
      } catch (batchErrors) {
        errors.push(...batchErrors);
      } finally {
        if (headTimer !== null) {
          clearTimer(headTimer);
          settings.signal?.removeEventListener?.('abort', onCallerAbort);
          // A stream still waiting for its turn settles (as aborted) now.
          releaseLater();
        }
      }
    }
  }
  if (candidates.length === 1 && !settings.signal?.aborted
      && (candidates[0].kind === 'hls' || candidates[0].kind === 'dash')
      && isTransientSingleRetry(errors[0])) {
    // A lone live TV stream often answers on the next try after a cold edge
    // cache fill or brief 502/503/504 rollover; give it one automatic retry.
    const retryDelay = Math.max(0, Number(options.retryDelayMs ?? 500));
    if (retryDelay > 0) await waitForPlaylistPoll(retryDelay, settings.signal);
    if (settings.signal?.aborted) throw abortError(settings.signal.reason);
    const retryController = new AbortController();
    try {
      const winner = await attempt(candidates[0], 0, retryController, false, true);
      applyStreamCandidate(item, winner.candidate, savedAddresses);
      return winner.relay;
    } catch (retryError) {
      if (retryError?.name === 'AbortError' && settings.signal?.aborted) throw retryError;
      errors.push(retryError);
    }
  }
  if (underlyingErrorCodes(errors).includes(MEDIA_REGISTRY_FULL)) {
    throw new MediaConnectionError(MEDIA_REGISTRY_FULL_MESSAGE, {
      attempts: candidates.length, errors, code: MEDIA_REGISTRY_FULL,
    });
  }
  if (candidates.length === 1 && errors[0]?.mediaRegistrationFailed) throw errors[0];
  throw new MediaConnectionError(
    `No working stream was reachable after ${candidates.length} attempt${candidates.length === 1 ? '' : 's'}.`,
    { attempts: candidates.length, errors },
  );
}
