/**
 * Thumbnail rendering + lazy artwork hydration.
 *
 *  - Cards mount with a lightweight <img> shell, but its relay request does
 *    not begin until the card is current/nearby.  This avoids flooding the
 *    local artwork relay when a catalog page renders hundreds of cards.
 *  - Missing artwork is resolved through the same viewport-aware flow.
 *
 * The `__query` filtering on items lives in filter.js — we don't touch it
 * here; we only act on items that the renderer has already decided to mount.
 */

import { el } from './utils.js';
import { ui } from './shell-refs.js';
import { thumbHydration } from './state.js';
import { getState } from '../../lib/state.js';
import { isContentAllowed } from '../../lib/content-rating.js';
import {
  artworkNeedsResolution,
  artworkSourceFor,
  invalidateExpiredArtwork,
  isArtworkRelayUrl,
  loadArtworkImage,
  playlistCoverSourceFor,
  resolveArtworkRelay,
} from '../../lib/artwork.js';

export {
  ARTWORK_MAX_CONCURRENT,
  ARTWORK_IMAGE_MAX_CONCURRENT,
  ARTWORK_TASK_TIMEOUT_MS,
  createTaskQueue,
  retryArtworkLookup,
} from '../../lib/artwork.js';

export const THUMBNAIL_EAGER_CARD_COUNT = 24;
export const THUMBNAIL_PREFETCH_MARGIN_PX = 1_800;

export function getThumbnailHydrationSignal() {
  if (!thumbHydration.abortController || thumbHydration.abortController.signal.aborted) {
    thumbHydration.abortController = new AbortController();
  }
  return thumbHydration.abortController.signal;
}

export function resetThumbnailHydrationScope() {
  if (thumbHydration.abortController && !thumbHydration.abortController.signal.aborted) {
    thumbHydration.abortController.abort();
  }
  thumbHydration.abortController = new AbortController();
  return thumbHydration.abortController.signal;
}

export function cancelThumbnailHydration() {
  if (thumbHydration.abortController && !thumbHydration.abortController.signal.aborted) {
    thumbHydration.abortController.abort();
  }
  thumbHydration.abortController = null;
}

/** Only an exact opaque local asset relay is safe to attach to an image.
 *  Provider HTTP(S) metadata must first pass through resolveArtworkRelay().
 *  Filters out null, undefined, '', the literal string "null", and any
 *  other garbage that occasionally slips through from upstream feeds. */
export function isValidThumbnailUrl(u) {
  return isArtworkRelayUrl(u);
}

function startThumbImage(img, opts = {}, item = null) {
  const src = img?.dataset?.artworkSrc;
  if (!img || !src || img.dataset.artworkStarted === 'true') return;
  const signal = opts.signal || getThumbnailHydrationSignal();
  if (signal.aborted) return;
  img.dataset.artworkStarted = 'true';
  void loadArtworkImage(img, src, {
    signal,
    priority: opts.priority ?? (opts.eager === true ? 20 : 5),
  }).then(() => {
    if (img.naturalWidth > 0) {
      img.classList.remove('errored');
      img.classList.add('loaded');
    }
  }).catch(async (error) => {
    if (error?.name === 'AbortError' || signal.aborted) {
      delete img.dataset.artworkStarted;
      return;
    }
    if (
      img.isConnected
      && item
      && isArtworkRelayUrl(src)
      && img.dataset.artworkRetried !== 'true'
      && invalidateExpiredArtwork(item)
    ) {
      img.dataset.artworkRetried = 'true';
      try {
        await resolveItemArtwork(item, { ...opts, signal });
        const fresh = artworkSourceFor(item);
        if (fresh && fresh !== src && !signal.aborted && img.isConnected) {
          img.dataset.artworkSrc = fresh;
          delete img.dataset.artworkStarted;
          startThumbImage(img, opts, item);
          return;
        }
      } catch (_) {}
    }
    if (img.isConnected && item && isArtworkRelayUrl(src) && !signal.aborted) {
      const cover = playlistCoverSourceFor(item);
      if (cover && cover !== src) {
        img.dataset.artworkSrc = cover;
        delete img.dataset.artworkStarted;
        startThumbImage(img, opts, item);
        return;
      }
    }
    if (img.isConnected) img.classList.add('errored');
  });
}

export function createThumbImage(item, opts = {}) {
  if (!isContentAllowed(item, getState().settings) || item?.__contentHidden === true) return null;
  // The user's own station picture first, then relay artwork, then the playlist default cover.
  const src = opts.sourceOverride || artworkSourceFor(item);
  if (!src) return null;
  const eager = opts.eager === true;
  const img = el('img', { attrs: {
    alt: '',
    decoding: 'async',
    fetchpriority: eager ? 'high' : 'low',
    referrerpolicy: 'no-referrer',
  } });
  if (item.type === 'tv' || item.type === 'radio') img.classList.add('logo-art');
  img.dataset.artworkSrc = src;
  if (eager) {
    queueMicrotask(() => startThumbImage(img, {
      ...opts,
      signal: opts.signal || getThumbnailHydrationSignal(),
      priority: opts.priority ?? 20,
      eager: true,
    }, item));
  }
  return img;
}

export function insertThumbImage(thumb, item, beforeNode = null, opts = {}) {
  if (!(opts.sourceOverride || artworkSourceFor(item)) || thumb.querySelector('img')) return;
  const img = createThumbImage(item, opts);
  if (!img) return;
  if (beforeNode?.parentNode === thumb) thumb.insertBefore(img, beforeNode);
  else thumb.appendChild(img);
}

/** Resolve missing artwork via the adapter's `resolveArtwork` (if exported).
 *  Promises are deduped by item id so concurrent callers share one request. */
export async function resolveItemArtwork(item, opts = {}) {
  if (!isContentAllowed(item, getState().settings) || item?.__contentHidden === true) return item;
  if (!item || isValidThumbnailUrl(item.thumbnail) || !artworkNeedsResolution(item)) return item;
  return resolveArtworkRelay(item, opts).catch((error) => {
    if (error?.name !== 'AbortError') console.warn('thumbnail hydrate failed:', error);
    throw error;
  });
}

async function hydrateCardThumbnail(item, thumb, beforeNode, opts = {}) {
  if (!item) return;
  let fallback = '';
  try {
    if (!artworkSourceFor(item)) await resolveItemArtwork(item, opts);
  } catch (_) {
    // resolveItemArtwork logs the terminal error after its bounded retries.
    // Fall back to a playlist default cover if one exists, else the placeholder.
    fallback = playlistCoverSourceFor(item);
  }
  if (!opts.signal?.aborted && thumb?.isConnected) {
    const nextOpts = !artworkSourceFor(item) && fallback ? { ...opts, sourceOverride: fallback } : opts;
    insertThumbImage(thumb, item, beforeNode, nextOpts);
    startThumbImage(thumb.querySelector('img'), opts, item);
  }
}

export function requestThumbnailHydration(card, item, thumb, beforeNode, opts = {}) {
  if (!isContentAllowed(item, getState().settings) || item?.__contentHidden === true) return;
  const hasArtwork = Boolean(artworkSourceFor(item));
  if (!hasArtwork && !artworkNeedsResolution(item)) return;
  const signal = opts.signal || getThumbnailHydrationSignal();
  const activate = (priority, eager) => {
    if (signal.aborted) return;
    const current = card.__item || item;
    const activeOptions = { ...opts, signal, priority, eager };
    if (artworkSourceFor(current)) {
      insertThumbImage(thumb, current, beforeNode, activeOptions);
      startThumbImage(thumb?.querySelector('img'), activeOptions, current);
    } else {
      hydrateCardThumbnail(current, thumb, beforeNode, activeOptions);
    }
  };
  if (opts.eager === true) {
    queueMicrotask(() => activate(20, true));
    return;
  }
  if (!('IntersectionObserver' in window)) {
    queueMicrotask(() => activate(20, true));
    return;
  }
  const candidateRoot = card.closest?.('.results') || ui.resultsHost?.parentNode || null;
  const observerRoot = candidateRoot?.classList?.contains?.('results') ? candidateRoot : null;
  if (thumbHydration.observer && thumbHydration.observerRoot !== observerRoot) {
    thumbHydration.observer.disconnect();
    thumbHydration.observer = null;
  }
  if (!thumbHydration.observer) {
    thumbHydration.observerRoot = observerRoot;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const cfg = entry.target.__thumbHydration;
        delete entry.target.__thumbHydration;
        if (!cfg || cfg.opts.signal.aborted) continue;
        const current = entry.target.__item || cfg.item;
        const rootRect = observerRoot?.getBoundingClientRect?.()
          || { top: 0, bottom: globalThis.innerHeight || 0 };
        const visibleNow = entry.boundingClientRect.bottom >= rootRect.top
          && entry.boundingClientRect.top <= rootRect.bottom;
        const activeOptions = {
          ...cfg.opts,
          priority: visibleNow ? 20 : 5,
          eager: visibleNow,
        };
        if (artworkSourceFor(current)) {
          insertThumbImage(cfg.thumb, current, cfg.beforeNode, activeOptions);
          startThumbImage(cfg.thumb?.querySelector('img'), activeOptions, current);
        } else {
          hydrateCardThumbnail(current, cfg.thumb, cfg.beforeNode, activeOptions);
        }
      }
    }, { root: observerRoot, rootMargin: `${THUMBNAIL_PREFETCH_MARGIN_PX}px 0px` });
    thumbHydration.observer = observer;
  }
  card.__thumbHydration = { item, thumb, beforeNode, opts: { ...opts, signal } };
  thumbHydration.observer.observe(card);
}
