/**
 * Clip Scenes: two hidden <video> elements ("decks") that load clips off
 * screen (clip-controller.js). Deck A is the clip drawn now, deck B the next
 * one, loaded, sought into its safe zone and checked (probeVideo) while A
 * plays, so a cut never waits and never shows a blank or a title card.
 *
 * The videos are muted, never put in the page and never connected to the
 * app's sound (audio-engine.js) or any WebAudio node: the music the
 * Visualizer follows stays the only sound. Every relay registration a deck
 * made is given back (expireMedia) when its clip is done with.
 */

export const CLIP_LOAD_TIMEOUT_MS = 22000;
export const CLIP_SEEK_TIMEOUT_MS = 8000;
export const PROBE_WAIT_MS = 280;
export const PROBE_WIDTH = 32;
export const PROBE_HEIGHT = 18;
export const PROBE_ATTEMPTS = 2;
/** How often the drawn clip's brightness is read (clip-renderer.js luma ceiling). */
export const LUMA_SAMPLE_MS = 120;
const PROBE_PASS = Object.freeze({
  lumaMin: 0.06, lumaMax: 0.94, contrast: 0.03, motion: 0.006,
});

const abortError = (message = 'Aborted') => (typeof DOMException === 'function'
  ? new DOMException(message, 'AbortError')
  : Object.assign(new Error(message), { name: 'AbortError' }));

/** Where to start a clip `duration` seconds long: the start of a short one,
 *  else somewhere past the opening titles and before the end credits. */
export function pickSafeStart(duration, random = Math.random) {
  const length = Number(duration);
  if (!Number.isFinite(length) || length <= 12) return 0;
  if (length <= 300) return length * (0.20 + random() * 0.55);
  return length * (0.15 + random() * 0.67);
}

/** The safe zone [from, to] of a clip `duration` seconds long. */
export function safeZone(duration) {
  const length = Number(duration);
  if (!Number.isFinite(length) || length <= 12) return [0, Math.max(0, (Number.isFinite(length) ? length : 0) * 0.9)];
  if (length <= 300) return [length * 0.20, length * 0.75];
  return [length * 0.15, length * 0.82];
}

/** The next place to look when a frame failed the probe: 12 % further on,
 *  wrapped inside the safe zone. */
export function nextProbeTime(at, duration) {
  const [from, to] = safeZone(duration);
  if (!(to > from)) return 0;
  const step = Number(duration) * 0.12;
  let next = at + step;
  if (next > to) next = from + ((next - to) % (to - from));
  return next;
}

/** Brightness (0..1) of the pixels of an RGBA array, one value per pixel. */
export function lumaGrid(data, width = PROBE_WIDTH, height = PROBE_HEIGHT) {
  const grid = new Float32Array(width * height);
  const count = Math.min(grid.length, Math.floor((data?.length || 0) / 4));
  for (let index = 0; index < count; index += 1) {
    const at = index * 4;
    grid[index] = (0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]) / 255 * (data[at + 3] / 255);
  }
  return grid;
}

/** Ignore empty frames and measure the brightness of the visible pixels. */
export function visibleLuma(data) {
  const grid = lumaGrid(data);
  let sum = 0;
  let coverage = 0;
  for (let index = 0; index < grid.length; index += 1) {
    sum += grid[index];
    coverage += data[index * 4 + 3] / 255;
  }
  return coverage >= grid.length * 0.01 ? sum / coverage : Number.NaN;
}

/** Mean brightness, contrast (mean distance from it) and motion (mean
 *  change from `before`) over the middle 60 % of the frame both ways, which
 *  leaves letterbox and pillarbox bars out. */
export function measureFrames(before, after, width = PROBE_WIDTH, height = PROBE_HEIGHT) {
  const x0 = Math.floor(width * 0.2);
  const x1 = Math.ceil(width * 0.8);
  const y0 = Math.floor(height * 0.2);
  const y1 = Math.ceil(height * 0.8);
  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) { sum += after[y * width + x]; count += 1; }
  }
  const meanLuma = count ? sum / count : 0;
  let spread = 0;
  let motion = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const at = y * width + x;
      spread += Math.abs(after[at] - meanLuma);
      motion += Math.abs(after[at] - before[at]);
    }
  }
  return { meanLuma, contrast: count ? spread / count : 0, motion: count ? motion / count : 0 };
}

/** The frames are worth showing: neither black nor white, some contrast,
 *  some movement. */
export function probePasses(metrics) {
  return Boolean(metrics) && metrics.meanLuma >= PROBE_PASS.lumaMin && metrics.meanLuma <= PROBE_PASS.lumaMax
    && metrics.contrast >= PROBE_PASS.contrast && metrics.motion >= PROBE_PASS.motion;
}

/** How good a failed probe still is (the best one is used after the last try). */
function probeScore(metrics) {
  const inRange = metrics.meanLuma >= PROBE_PASS.lumaMin && metrics.meanLuma <= PROBE_PASS.lumaMax ? 1 : 0;
  return inRange + metrics.contrast * 4 + metrics.motion * 20 + (metrics.cutout ? 1 : 0);
}

/** Completely black (or a flat gray card): never shown. */
function probeBlank(metrics) {
  return !metrics.cutout && metrics.meanLuma < 0.008 && metrics.contrast < 0.003;
}

function sleep(ms, signal, timers) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const onAbort = () => { timers.clearTimeout(timer); reject(abortError()); };
    const timer = timers.setTimeout(() => { signal?.removeEventListener?.('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

/** `name` fired on `video` (or `ready()` already holds); rejects on an error
 *  event, the signal, or after `ms`. */
function waitFor(video, name, ms, signal, timers, ready = null, start = null) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    if (ready?.()) { resolve(); return; }
    let timer = null;
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      video.removeEventListener?.(name, onEvent);
      video.removeEventListener?.('error', onError);
      signal?.removeEventListener?.('abort', onAbort);
      if (timer !== null) timers.clearTimeout(timer);
      fn(value);
    };
    function onEvent() { finish(resolve); }
    function onError() { finish(reject, new Error('The clip could not be loaded.')); }
    function onAbort() { finish(reject, abortError()); }
    video.addEventListener?.(name, onEvent);
    video.addEventListener?.('error', onError);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = timers.setTimeout(() => finish(reject, new Error('The clip took too long to load.')), ms);
    try { start?.(); } catch (error) { finish(reject, error); }
  });
}

/** Stop waiting immediately, even if the allocation POST still owes us a token. */
function waitForFill(task, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    if (signal.aborted) onAbort();
  });
}

/** The off-screen 32 x 18 canvas the probe and the brightness reading use. */
function createScratch(doc) {
  let canvas = null;
  let context = null;
  return {
    /** The RGBA pixels of `video`'s frame now. Throws when the canvas
     *  cannot be read (a tainted canvas) or made. */
    read(video) {
      if (!canvas) {
        canvas = doc?.createElement?.('canvas') || null;
        if (canvas) {
          canvas.width = PROBE_WIDTH;
          canvas.height = PROBE_HEIGHT;
          context = canvas.getContext?.('2d', { willReadFrequently: true }) || null;
        }
      }
      if (!context) throw new Error('No canvas to read the clip with.');
      // Replace every pixel, including transparent areas of the new frame.
      context.globalCompositeOperation = 'copy';
      context.drawImage(video, 0, 0, PROBE_WIDTH, PROBE_HEIGHT);
      return context.getImageData(0, 0, PROBE_WIDTH, PROBE_HEIGHT).data;
    },
    release() {
      if (canvas) { canvas.width = 0; canvas.height = 0; }
      canvas = null;
      context = null;
    },
  };
}

/**
 * @param {object} options
 * @param {Document} options.doc
 * @param {(clip, { signal }) => Promise<{ url, mediaId, computerToken, folderToken, builtinToken }>} options.resolveStream
 *        clip-search.js resolveClipStream
 * @param {(mediaId, grace) => Promise} [options.expireMedia]  gives a relay registration back
 * @param {(token) => Promise} [options.releaseComputer]  gives a Computer file back
 * @param {(token) => Promise} [options.releaseBuiltin]  releases a Built-in clip URL
 * @param {(token) => Promise} [options.releaseFolder]  releases a My Clips Folder URL
 * @param {(text) => void} [options.onStatus]
 * @param {(clip) => void} [options.onClipActive]  a clip became deck A
 * @param {{ setTimeout, clearTimeout, now }} [options.timers]
 * @param {(video, { signal }) => Promise<{ meanLuma, contrast, motion }>} [options.probeFrame]
 *        replaces the canvas probe (tests)
 * @param {() => number} [options.random]
 */
export function createClipDecks({
  doc = globalThis.document,
  resolveStream,
  expireMedia = null,
  releaseComputer = null,
  releaseFolder = null,
  releaseBuiltin = null,
  onStatus = () => {},
  onClipActive = () => {},
  timers = {},
  probeFrame = null,
  random = Math.random,
} = {}) {
  const clock = {
    setTimeout: timers.setTimeout || ((fn, ms) => setTimeout(fn, ms)),
    clearTimeout: timers.clearTimeout || ((handle) => clearTimeout(handle)),
    now: timers.now || (() => globalThis.performance?.now?.() ?? Date.now()),
  };
  const scratch = createScratch(doc);
  let destroyed = false;
  let paused = false;
  let loadSeq = 0;
  let lumaAt = -Infinity;
  let luma = Number.NaN;
  // Frame versions come from one counter, so a version never repeats
  // across the two decks.
  let serial = 0;

  function makeVideo() {
    const video = doc.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.setAttribute?.('muted', '');
    video.setAttribute?.('playsinline', '');
    video.setAttribute?.('crossorigin', 'anonymous');
    video.setAttribute?.('aria-hidden', 'true');
    return video;
  }
  const deckOf = (name) => ({
    name, video: null, clip: null, handle: null, ready: false, version: 0, lastTime: Number.NaN, callbackAt: -Infinity, watching: false, watchId: null, abort: null,
    anchor: Number.NaN, // where the clip began on deck A (s): Bar-Locked Loops go back here
  });
  let active = deckOf('A');
  let staged = deckOf('B');

  function videoOf(deck) {
    if (!deck.video) {
      const video = makeVideo();
      // Kept for the video's whole life: a clip that breaks while it plays
      // (or waits ready in deck B) is let go of at once, never drawn stuck.
      video.addEventListener?.('error', () => videoFailed(video));
      deck.video = video;
    }
    return deck.video;
  }
  function videoFailed(video) {
    if (destroyed) return;
    if (active.video === video && active.ready) failActive();
    else if (staged.video === video && staged.ready) dropStaged();
  }
  /** Deck A's video failed: emptied and given back; the controller recovers. */
  function failActive() {
    dropActive();
    onStatus('active-error');
  }

  function release(handle) {
    if (!handle) return;
    if (handle.mediaId && expireMedia) Promise.resolve().then(() => expireMedia(handle.mediaId, 0)).catch(() => {});
    if (handle.builtinToken && releaseBuiltin) Promise.resolve().then(() => releaseBuiltin(handle.builtinToken)).catch(() => {});
    if (handle.folderToken && releaseFolder) Promise.resolve().then(() => releaseFolder(handle.folderToken)).catch(() => {});
    if (handle.computerToken && releaseComputer) Promise.resolve().then(() => releaseComputer(handle.computerToken)).catch(() => {});
  }

  function unwatch(deck) {
    if (deck.watchId !== null) {
      try { deck.video?.cancelVideoFrameCallback?.(deck.watchId); } catch (_) {}
    }
    deck.watchId = null;
    deck.watching = false;
  }
  function watch(deck) {
    const video = deck.video;
    if (!video || deck.watching || typeof video.requestVideoFrameCallback !== 'function') return;
    deck.watching = true;
    const step = () => {
      if (!deck.watching || deck.video !== video) return;
      serial += 1;
      deck.version = serial;
      deck.callbackAt = clock.now();
      deck.watchId = video.requestVideoFrameCallback(step);
    };
    deck.watchId = video.requestVideoFrameCallback(step);
  }

  /** Empties a deck: its load stopped, its video emptied, its registration
   *  given back. */
  function clear(deck) {
    deck.abort?.abort();
    deck.abort = null;
    deck.ready = false;
    unwatch(deck);
    const video = deck.video;
    if (video) {
      try { video.pause?.(); } catch (_) {}
      if (video.getAttribute?.('src') !== null || video.src) {
        try { video.removeAttribute?.('src'); } catch (_) {}
        try { video.load?.(); } catch (_) {}
      }
    }
    release(deck.handle);
    deck.handle = null;
    deck.clip = null;
    deck.lastTime = Number.NaN;
    deck.callbackAt = -Infinity;
    deck.anchor = Number.NaN;
  }

  async function probeVideo(video, signal) {
    if (probeFrame) return probeFrame(video, { signal });
    // Let the off-page decoder paint the seeked frame before frame 1 is read
    // (otherwise it can come back as an all-zero black canvas).
    await sleep(140, signal, clock);
    const before = lumaGrid(scratch.read(video));
    await sleep(PROBE_WAIT_MS, signal, clock);
    const after = scratch.read(video);
    const metrics = measureFrames(before, lumaGrid(after));
    if (probeBlank(metrics)) {
      // An all-black dancer on transparent video still has a visible shape.
      // Fully transparent frames and solid black frames remain blank.
      let low = 255;
      let high = 0;
      for (let i = 3; i < after.length; i += 4) {
        low = Math.min(low, after[i]);
        high = Math.max(high, after[i]);
      }
      metrics.cutout = high - low > 32;
    }
    return metrics;
  }

  async function seek(video, at, signal) {
    if (!(at >= 0) || Math.abs((Number(video.currentTime) || 0) - at) < 0.05) return;
    await waitFor(video, 'seeked', Math.min(CLIP_SEEK_TIMEOUT_MS, CLIP_LOAD_TIMEOUT_MS), signal, clock, null, () => { video.currentTime = at; });
  }

  async function play(video) {
    try { await video.play?.(); } catch (error) { if (error?.name !== 'AbortError') throw error; }
  }

  /** Loads `clip` into `deck`: the stream, its first data, a start in the
   *  safe zone and a frame that passes the probe (or the best of three).
   *  Paused at that frame when done. */
  async function fill(deck, clip, signal, { manual = false } = {}) {
    const handle = await resolveStream(clip, { signal });
    if (signal.aborted) { release(handle); throw abortError(); }
    deck.handle = handle;
    const video = videoOf(deck);
    video.src = handle.url;
    try { video.load?.(); } catch (_) {}
    await waitFor(video, 'loadedmetadata', CLIP_LOAD_TIMEOUT_MS, signal, clock, () => video.readyState >= 1);
    const duration = Number(video.duration);
    let at = pickSafeStart(duration, random);
    // A slow or non-seekable stream plays from the start instead of failing.
    try {
      await seek(video, at, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      if (at > 0) {
        try { video.currentTime = 0; } catch (_) {}
      }
      at = Number(video.currentTime) || 0;
    }
    await waitFor(video, 'loadeddata', CLIP_LOAD_TIMEOUT_MS, signal, clock, () => video.readyState >= 2);
    await play(video);
    signal.throwIfAborted();
    let best = null;
    let bestAt = at;
    for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt += 1) {
      const metrics = await probeVideo(video, signal);
      if (signal.aborted) throw abortError();
      if (probePasses(metrics)) { best = metrics; bestAt = Number(video.currentTime) || at; break; }
      if (!best || probeScore(metrics) > probeScore(best)) { best = metrics; bestAt = Number(video.currentTime) || at; }
      if (attempt === PROBE_ATTEMPTS - 1 || !Number.isFinite(duration) || duration <= 0) break;
      at = nextProbeTime(at, duration);
      try {
        await seek(video, at, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        break;
      }
    }
    const hasFrame = video.readyState >= 2 && video.videoWidth !== 0;
    if (!best || (probeBlank(best) && !(manual && hasFrame))) throw new Error('The clip shows only a blank picture.');
    if (!probePasses(best) && Math.abs((Number(video.currentTime) || 0) - bestAt) > 1) {
      // A stream that will not seek back plays from where it is: it already passed.
      try {
        await seek(video, bestAt, signal);
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    signal.throwIfAborted();
    try { video.pause?.(); } catch (_) {}
    deck.ready = true;
  }

  /** Loads `clip` into the staging deck (B), giving up after
   *  CLIP_LOAD_TIMEOUT_MS. True when it is ready; false when it failed or
   *  another load took its place. With `immediate` (or nothing in deck A)
   *  it then becomes deck A at once. */
  async function loadClip(clip, { immediate = false, manual = false } = {}) {
    if (destroyed || !clip) return false;
    clear(staged);
    const seq = ++loadSeq;
    const controller = new AbortController();
    const deck = staged;
    deck.abort = controller;
    deck.clip = clip;
    const timer = clock.setTimeout(() => controller.abort(), CLIP_LOAD_TIMEOUT_MS);
    try {
      onStatus('loading');
      controller.signal.throwIfAborted();
      await waitForFill(fill(deck, clip, controller.signal, { manual }), controller.signal);
    } catch (error) {
      if (deck.abort === controller) {
        // Failed or timed out (not replaced): the deck is emptied for the next one.
        clear(deck);
        if (!destroyed) onStatus('failed', error);
      }
      return false;
    } finally {
      clock.clearTimeout(timer);
    }
    if (destroyed || seq !== loadSeq || deck !== staged || deck.abort !== controller) return false;
    deck.abort = null;
    if (immediate || !active.clip) promoteStaged();
    onStatus('ready');
    return true;
  }

  /** Deck B becomes deck A: the old A is emptied and its registration given
   *  back. False (nothing changes) unless B is ready. */
  function promoteStaged() {
    if (destroyed || !staged.ready) return false;
    const old = active;
    active = staged;
    staged = old;
    clear(staged);
    serial += 1;
    active.version = serial;
    active.lastTime = Number.NaN;
    active.anchor = Math.max(0, Number(active.video?.currentTime) || 0);
    lumaAt = -Infinity;
    luma = Number.NaN;
    if (!paused) {
      play(active.video).catch(() => {});
      watch(active);
    }
    onClipActive(active.clip);
    return true;
  }

  function pause() {
    if (paused) return;
    paused = true;
    unwatch(active);
    try { active.video?.pause?.(); } catch (_) {}
  }
  function resume() {
    if (destroyed || !paused) return;
    paused = false;
    if (active.ready && active.video) {
      if (active.video.paused !== false) play(active.video).catch(() => {});
      watch(active);
    }
  }

  /** Both decks emptied (every registration given back); usable again. */
  function reset() {
    loadSeq += 1;
    clear(staged);
    clear(active);
    onClipActive(null);
  }

  /** The staging deck emptied (its clip was hidden, the list changed). */
  function dropStaged() {
    loadSeq += 1;
    clear(staged);
  }

  function dropActive() {
    clear(active);
    onClipActive(null);
  }

  /** Deck A's loop starts from where it is now (a loop turned on mid-clip). */
  function markAnchor() {
    if (!active.ready || !active.video) return Number.NaN;
    active.anchor = Math.max(0, Number(active.video.currentTime) || 0);
    return active.anchor;
  }
  /** Deck A jumps to `at` seconds (a Bar-Locked Loop going round). False
   *  when there is no clip, or it is still seeking. */
  function seekActive(at) {
    const video = active.ready ? active.video : null;
    if (!video || video.seeking === true || !(at >= 0)) return false;
    try { video.currentTime = at; } catch (_) { return false; }
    return true;
  }

  return {
    loadClip,
    preloadClip: (clip) => loadClip(clip, { immediate: false }),
    promoteStaged,
    pause,
    resume,
    reset,
    dropStaged,
    dropActive,
    markAnchor,
    seekActive,
    /** Where deck A's clip began (s), NaN when none. */
    get anchorTime() { return active.ready ? active.anchor : Number.NaN; },
    /** Deck A's length (s), NaN when not known. */
    get activeDuration() { return active.ready && active.video ? Number(active.video.duration) : Number.NaN; },
    /** Deck A's place now (s), NaN when none. */
    get activeTime() { return active.ready && active.video ? Number(active.video.currentTime) : Number.NaN; },
    /** Deck A is still finishing a seek. */
    get activeSeeking() { return Boolean(active.ready && active.video?.seeking === true); },
    get activeVideo() { return active.ready ? active.video : null; },
    get activeClip() { return active.ready ? active.clip : null; },
    get stagedClip() { return staged.clip; },
    get stagedReady() { return staged.ready; },
    /** Deck A has a decoded frame to draw. */
    get activeReady() {
      if (active.ready && active.video?.error) {
        failActive();
        return false;
      }
      return Boolean(active.ready && active.video && !active.video.error && (active.video.readyState ?? 4) >= 2);
    },
    get loading() { return Boolean(staged.abort); },
    /** The clip deck B is loading now (for the panel's status line). */
    get loadingClip() { return staged.abort ? staged.clip : null; },
    get paused() { return paused; },
    /** Changes whenever deck A has a new decoded frame (the renderer uploads
     *  only then): counted by requestVideoFrameCallback while it fires, else
     *  by the video's time moving on. */
    get frameVersion() {
      const video = active.video;
      if (video && active.ready && clock.now() - active.callbackAt > 500) {
        const time = Number(video.currentTime);
        if (time !== active.lastTime) {
          active.lastTime = time;
          serial += 1;
          active.version = serial;
        }
      }
      return active.version;
    },
    /** Deck A's mean brightness (0..1), read at most every LUMA_SAMPLE_MS;
     *  NaN when it cannot be read. */
    get activeLuma() {
      const video = active.ready ? active.video : null;
      if (!video) return Number.NaN;
      const now = clock.now();
      if (now - lumaAt < LUMA_SAMPLE_MS) return luma;
      lumaAt = now;
      try {
        luma = visibleLuma(scratch.read(video));
      } catch (_) {
        luma = Number.NaN;
      }
      return luma;
    },
    destroy() {
      if (destroyed) return;
      reset();
      destroyed = true;
      for (const deck of [active, staged]) deck.video = null;
      scratch.release();
    },
  };
}
