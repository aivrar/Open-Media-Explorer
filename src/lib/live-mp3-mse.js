/**
 * Low-latency live MP3 radio playback over Media Source Extensions (MSE).
 *
 * Chromium's native <audio src="..."> demuxer buffers a large probe window for
 * indeterminate-length live audio/mpeg streams (often 12-20+ seconds at 128-192
 * kbps), causing live MP3 stations to stall or time out. Streaming the same
 * same-origin relay response into an MSE SourceBuffer('audio/mpeg') starts
 * playback in ~0.4s while keeping Web Audio EQ, visualizer taps, ICY now-playing
 * polling, and live recording intact.
 */

const MP3_MIME = 'audio/mpeg';
const EVICT_BEHIND_SEC = 30;
const EVICT_MIN_SPAN_SEC = 15;
const PAUSED_BUFFER_AHEAD_SEC = 20;
const MAX_QUEUE_BYTES = 1024 * 1024;
const MP3_CONTENT_TYPE_RE = /^audio\/(?:mpeg|mp3|x-mpeg|x-mp3)(?:\s*;|$)/i;
const KNOWN_NON_MP3_CODEC_RE = /^(?:aac|aac\+|he-aac|he-aacv2|ogg|opus|vorbis|flac|wav|pcm|webm|alac|wma)$/i;

export function isMp3ContentType(value) {
  return typeof value === 'string' && MP3_CONTENT_TYPE_RE.test(value.trim());
}

export function shouldTryLiveMp3Mse({
  url,
  kind,
  delivery,
  relayAvailable,
  computerPlayback,
  partPlayback,
  codec,
  MediaSourceImpl = globalThis.MediaSource,
  urlImpl = globalThis.URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!relayAvailable || computerPlayback || partPlayback) return false;
  if (kind !== 'audio' || delivery === 'on-demand') return false;
  if (typeof url !== 'string' || !url.startsWith('/api/v1/media/')) return false;
  const cleanCodec = typeof codec === 'string' ? codec.trim() : '';
  if (cleanCodec && KNOWN_NON_MP3_CODEC_RE.test(cleanCodec)) return false;
  if (typeof fetchImpl !== 'function') return false;
  if (typeof urlImpl?.createObjectURL !== 'function') return false;
  if (typeof MediaSourceImpl !== 'function' || typeof MediaSourceImpl.isTypeSupported !== 'function') return false;
  try {
    return MediaSourceImpl.isTypeSupported(MP3_MIME) === true;
  } catch (_) {
    return false;
  }
}

function hasFiniteContentLength(header) {
  if (typeof header !== 'string') return false;
  const trimmed = header.trim();
  return /^\d+$/.test(trimmed) && Number(trimmed) > 0;
}

function waitForEvent(target, type, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      target.removeEventListener?.(type, onEvent);
      signal?.removeEventListener?.('abort', onAbort);
    };
    target.addEventListener?.(type, onEvent, { once: true });
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function bufferedBounds(sb) {
  try {
    const len = sb?.buffered?.length || 0;
    if (!len) return null;
    return { start: sb.buffered.start(0), end: sb.buffered.end(len - 1) };
  } catch (_) {
    return null;
  }
}

/**
 * Create a cancellable live MP3 MSE session bound to `audio` and `url`.
 * Call `start()` to open the relay stream; if the stream turns out not to be a
 * live MP3 stream, `start()` cleanly aborts and returns `false` so the caller
 * can fall back to `audio.src = url`.
 */
export function createLiveMp3Mse(audio, url, {
  onError,
  fetchImpl = globalThis.fetch,
  MediaSourceImpl = globalThis.MediaSource,
  urlImpl = globalThis.URL,
} = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  let destroyed = false;
  let reader = null;
  let mediaSource = null;
  let sourceBuffer = null;
  let objectUrl = '';
  let pausedResumeListener = null;
  const queue = [];
  let queuedBytes = 0;
  let pumping = false;
  let readDone = false;
  let errored = false;

  function revokeUrl() {
    if (!objectUrl) return;
    const toRevoke = objectUrl;
    objectUrl = '';
    try { urlImpl?.revokeObjectURL?.(toRevoke); } catch (_) {}
  }

  function clearPauseWait() {
    if (!pausedResumeListener) return;
    audio?.removeEventListener?.('play', pausedResumeListener);
    pausedResumeListener = null;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearPauseWait();
    queue.length = 0;
    queuedBytes = 0;
    try { controller.abort(); } catch (_) {}
    const activeReader = reader;
    reader = null;
    if (activeReader) {
      try { activeReader.cancel().catch(() => {}); } catch (_) {}
    }
    const sb = sourceBuffer;
    sourceBuffer = null;
    const ms = mediaSource;
    mediaSource = null;
    if (sb && ms?.readyState === 'open') {
      try { if (sb.updating) sb.abort(); } catch (_) {}
    }
    if (ms?.readyState === 'open') {
      try { ms.endOfStream(); } catch (_) {}
    }
    revokeUrl();
  }

  function reportStreamFailure(error) {
    if (destroyed || errored) return;
    errored = true;
    const ms = mediaSource;
    const sb = sourceBuffer;
    if (ms?.readyState === 'open' && (!sb || !sb.updating)) {
      try { ms.endOfStream('network'); } catch (_) {}
    }
    if (typeof onError === 'function') onError(error);
  }

  function waitIfPausedAhead() {
    if (destroyed || !audio?.paused) return Promise.resolve();
    const bounds = bufferedBounds(sourceBuffer);
    const now = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    if (!bounds || bounds.end - now < PAUSED_BUFFER_AHEAD_SEC) return Promise.resolve();
    return new Promise((resolve) => {
      if (destroyed || !audio.paused) {
        resolve();
        return;
      }
      const finish = () => {
        clearPauseWait();
        signal.removeEventListener?.('abort', finish);
        resolve();
      };
      pausedResumeListener = finish;
      audio.addEventListener?.('play', finish, { once: true });
      signal.addEventListener?.('abort', finish, { once: true });
    });
  }

  function evictIfNeeded(aggressive = false) {
    const sb = sourceBuffer;
    if (!sb || sb.updating || mediaSource?.readyState !== 'open') return false;
    const bounds = bufferedBounds(sb);
    if (!bounds) return false;
    const now = Number.isFinite(audio?.currentTime) ? audio.currentTime : 0;
    const keepBehind = aggressive ? 5 : EVICT_BEHIND_SEC;
    const evictTo = Math.min(bounds.end - 2, Math.max(0, now - keepBehind));
    const minSpan = aggressive ? 1 : EVICT_MIN_SPAN_SEC;
    if (!(evictTo - bounds.start >= minSpan)) return false;
    try {
      sb.remove(bounds.start, evictTo);
      return true;
    } catch (_) {
      return false;
    }
  }

  function flushQueue() {
    if (destroyed || !sourceBuffer || mediaSource?.readyState !== 'open') return;
    if (sourceBuffer.updating) return;
    if (evictIfNeeded(false)) return;
    if (!queue.length) {
      if (readDone && !errored && mediaSource.readyState === 'open') {
        reportStreamFailure(new Error('Live MP3 stream ended unexpectedly.'));
      }
      return;
    }
    const chunk = queue.shift();
    queuedBytes = Math.max(0, queuedBytes - chunk.byteLength);
    try {
      sourceBuffer.appendBuffer(chunk);
    } catch (error) {
      if (error?.name === 'QuotaExceededError') {
        queue.unshift(chunk);
        queuedBytes += chunk.byteLength;
        if (evictIfNeeded(true)) return;
      }
      reportStreamFailure(error);
    }
  }

  async function pumpReader() {
    if (pumping || !reader) return;
    pumping = true;
    try {
      while (!destroyed && reader) {
        await waitIfPausedAhead();
        if (destroyed || !reader) break;
        const { done, value } = await reader.read();
        if (destroyed) break;
        if (done) {
          readDone = true;
          flushQueue();
          break;
        }
        if (value && value.byteLength > 0) {
          const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
          // Bound queued memory if decoding falls behind while keeping fresh frames.
          while (queuedBytes + chunk.byteLength > MAX_QUEUE_BYTES && queue.length > 0) {
            const dropped = queue.shift();
            queuedBytes = Math.max(0, queuedBytes - dropped.byteLength);
          }
          queue.push(chunk);
          queuedBytes += chunk.byteLength;
          flushQueue();
        }
      }
    } catch (error) {
      if (!destroyed && error?.name !== 'AbortError') {
        reportStreamFailure(error);
      }
    } finally {
      pumping = false;
    }
  }

  async function start() {
    if (destroyed) return false;
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
    } catch (_) {
      return false;
    }
    if (destroyed) {
      try { response?.body?.cancel?.().catch?.(() => {}); } catch (_) {}
      return false;
    }
    const contentType = response?.headers?.get?.('content-type') || '';
    const contentLength = response?.headers?.get?.('content-length') || '';
    const canStream = Boolean(
      response?.ok
      && isMp3ContentType(contentType)
      && !hasFiniteContentLength(contentLength)
      && typeof response?.body?.getReader === 'function',
    );
    if (!canStream) {
      try { response?.body?.cancel?.().catch?.(() => {}); } catch (_) {}
      try { controller.abort(); } catch (_) {}
      return false;
    }
    reader = response.body.getReader();
    const ms = new MediaSourceImpl();
    mediaSource = ms;
    objectUrl = urlImpl.createObjectURL(ms);
    const opened = waitForEvent(ms, 'sourceopen', signal);
    audio.src = objectUrl;
    try {
      await opened;
    } catch (_) {
      destroy();
      return false;
    }
    if (destroyed || mediaSource !== ms) return false;
    revokeUrl();
    try {
      sourceBuffer = ms.addSourceBuffer(MP3_MIME);
      if (sourceBuffer.mode !== undefined) {
        try { sourceBuffer.mode = 'sequence'; } catch (_) {}
      }
      sourceBuffer.addEventListener?.('updateend', flushQueue);
      sourceBuffer.addEventListener?.('error', (event) => reportStreamFailure(event));
    } catch (_) {
      destroy();
      return false;
    }
    void pumpReader();
    return true;
  }

  return {
    start,
    destroy,
    get active() { return !destroyed && Boolean(mediaSource); },
  };
}
