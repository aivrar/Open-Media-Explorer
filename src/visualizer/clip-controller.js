/**
 * Clip Scenes: the controller (index.js makes one, with the panel's makers
 * and a few hooks into the tab). It brings together the search
 * (clip-search.js), the two video decks (clip-decks.js), the WebGL renderer
 * (clip-renderer.js) and the panel section (clip-panel.js).
 *
 *   Scenes  nothing runs: no video, no search, no timer (the default).
 *   Clips   clips only, a new one every N bars (or on Next). The scene
 *           stays until the first clip has a frame, so there is never a
 *           blank; the next clip is always loaded ahead in deck B.
 *   Blend   as Clips, but the scene is drawn into a backing texture and the
 *           clip is composited over it with a layer blend mode (Screen, Add,
 *           Overlay, Multiply, Difference, Lighten, Darken, Normal). The
 *           HUD's Next steps the scene; the panel's Next steps the clip.
 *
 * Look, Framing and Blend may each be Shuffle: a new one (never the same
 * twice in a row) is rolled whenever a clip becomes the active one.
 *   Mix     clips take turns with the scenes: at each change (the clips' own
 *           "Change every", whatever Scene Shuffle is set to) a scene gives
 *           way to a clip and back. The HUD's Next returns from a clip to the scene.
 *
 * Clip cuts and Mix turns use the tab's guarded picture transition. The clip
 * is drawn where the scene would be, so effects, Color travel and overlays
 * apply to it too.
 *
 * Nothing is made until a clip is wanted. The notice and visibility state
 * pause playback. A held picture can show a still frame from a manual Play.
 */

import {
  DEFAULT_VISUALIZER_CLIP_SOURCES, VISUALIZER_CLIP_BARS, VISUALIZER_CLIP_BLENDS, VISUALIZER_CLIP_BLEND_CHOICES, VISUALIZER_CLIP_FITS,
  VISUALIZER_CLIP_FIT_CHOICES, VISUALIZER_CLIP_MODES, VISUALIZER_CLIP_POOLS, VISUALIZER_CLIP_SAVED_MAX, VISUALIZER_CLIP_SHUFFLE,
  VISUALIZER_CLIP_SOURCE_IDS, VISUALIZER_CLIP_STYLES, VISUALIZER_CLIP_STYLE_CHOICES, normalizeVisualizerClipBlend,
  normalizeVisualizerClipBlendAmount, normalizeVisualizerClipFit, normalizeVisualizerClipHidden, normalizeVisualizerClipSaved,
  normalizeVisualizerClipSources, normalizeVisualizerClipStyle,
} from '../lib/visualizer-settings.js';
import { expireMedia } from '../lib/capture-client.js';
import { releaseComputerMedia } from '../lib/computer-client.js';
import { compactClip } from './clip-cards.js';
import { createClipDecks } from './clip-decks.js';
import { CLIP_FITS, CLIP_STYLES, createClipRenderer } from './clip-renderer.js';
import {
  CLIP_TEXT, buildClipPanel, clipSummary, showClipPanel, wireClipPanel,
} from './clip-panel.js';

/** How long a failed search waits before Free-Flow asks again (ms). */
export const CLIP_SEARCH_RETRY_MS = 30000;
/** After this many clips in a row would not play, a pause before the next. */
export const CLIP_FAILS_BEFORE_REST = 6;
export const CLIP_FAIL_REST_MS = 4000;
/** No frame drawn for this long: the clip is paused (ms). */
export const CLIP_IDLE_PAUSE_MS = 1500;
/** A change of picture still not made after this long is given up (ms). */
export const CLIP_PICTURE_STUCK_MS = 4000;
const WATCH_MS = 1000;
/** Seconds a bar is taken to last when the music gives no bar clock. */
const FALLBACK_BAR_S = 2;

function shuffled(list, random) {
  const out = list.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/**
 * @param {object} options
 * @param {Function} options.el, options.selectField  the panel's makers
 * @param {{ body }} options.section  section('Clip Scenes', 'clips')
 * @param {Function} options.listen  adds a listener removed on destroy
 * @param {(id, text) => void} [options.summarize]
 * @param {object} [options.extras]  normalizeVisualizerExtras of the settings
 * @param {(partial) => void} [options.saveSettings]
 * @param {() => WebGLRenderingContext | null} [options.gl]  null while lost
 * @param {() => { width, height } | null} [options.size]  the drawing size
 * @param {(apply) => void} [options.change]  a change of picture (guardedChange)
 * @param {() => void} [options.redraw]  draws a held picture again
 * @param {object} [options.deps]  searchClips, resolveClipStream, createClipDecks,
 *        createClipRenderer, expireMedia, releaseComputerMedia (tests)
 */
export function createClipController({
  doc = globalThis.document,
  el,
  selectField,
  section,
  listen,
  summarize = () => {},
  extras = {},
  saveSettings: storeSettings = () => {},
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(handle),
  clock = () => globalThis.performance?.now?.() ?? Date.now(),
  gl: glOf = () => null,
  glMode = 'webgl',
  size = () => null,
  change = (apply) => apply(),
  redraw = () => {},
  wake = () => {},
  canPlay = () => true,
  random = Math.random,
  deps = {},
} = {}) {
  const searchFn = deps.searchClips || (async (options) => (await import('./clip-search.js')).searchClips(options));
  const resolveFn = deps.resolveClipStream || (async (clip, options) => (await import('./clip-search.js')).resolveClipStream(clip, options));
  const makeDecks = deps.createClipDecks || createClipDecks;
  const makeRenderer = deps.createClipRenderer || createClipRenderer;
  const expire = deps.expireMedia || expireMedia;
  const releaseComputer = deps.releaseComputerMedia || releaseComputerMedia;

  let mode = VISUALIZER_CLIP_MODES.includes(extras.visualizerClipMode) ? extras.visualizerClipMode : 'scenes';
  let style = normalizeVisualizerClipStyle(extras.visualizerClipStyle);
  let blend = normalizeVisualizerClipBlend(extras.visualizerClipBlend);
  let blendAmount = normalizeVisualizerClipBlendAmount(extras.visualizerClipBlendAmount);
  let fit = normalizeVisualizerClipFit(extras.visualizerClipFit);
  let pool = VISUALIZER_CLIP_POOLS.includes(extras.visualizerClipPool) ? extras.visualizerClipPool : 'search';
  let bars = VISUALIZER_CLIP_BARS.includes(extras.visualizerClipBars) ? extras.visualizerClipBars : 16;
  let sources = normalizeVisualizerClipSources(extras.visualizerClipSources, extras.visualizerClipSource);
  /** One of `list` other than `previous` (Shuffle never repeats at once). */
  const roll = (list, previous) => {
    const options = list.filter((id) => id !== previous);
    return options[Math.min(options.length - 1, Math.floor(random() * options.length))] || list[0];
  };
  // The look, framing and blend drawn now (a Shuffle choice's current roll).
  let activeStyle = style === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_STYLES, '') : style;
  let activeFit = fit === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_FITS, '') : fit;
  let activeBlend = blend === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_BLENDS, '') : blend;
  /** A new clip: every Shuffle choice rolls again. */
  function rollShuffles() {
    if (style === VISUALIZER_CLIP_SHUFFLE) activeStyle = roll(VISUALIZER_CLIP_STYLES, activeStyle);
    if (fit === VISUALIZER_CLIP_SHUFFLE) activeFit = roll(VISUALIZER_CLIP_FITS, activeFit);
    if (blend === VISUALIZER_CLIP_SHUFFLE) activeBlend = roll(VISUALIZER_CLIP_BLENDS, activeBlend);
  }
  /** The single source earlier releases read ('all' for several). */
  const legacySource = () => (sources.length === 1 ? sources[0] : 'all');
  let query = typeof extras.visualizerClipQuery === 'string' ? extras.visualizerClipQuery : '';
  let saved = normalizeVisualizerClipSaved(extras.visualizerClipSaved);
  let hidden = normalizeVisualizerClipHidden(extras.visualizerClipHidden);

  let results = []; // the panel's search results (cards, with their items)
  let queue = []; // Free-Flow's clips still to come
  let savedAt = -1; // My Clips: the one last loaded
  let decks = null;
  let renderer = null;
  let rendererFailed = false;
  let visible = false; // a clip is drawn in place of the scene
  let shownActive = false;
  let picturePending = false;
  let pendingSince = -Infinity;
  let pictureVersion = 0;
  let manualLoad = null;
  let manualFailed = false;
  let wantCut = false; // a cut is due as soon as deck B is ready
  let searching = false;
  let searchNote = '';
  let searchAbort = null;
  let queueAbort = null;
  let queueRetryAt = -Infinity;
  let noClips = false;
  let failures = 0;
  let activeErrors = 0; // playing clips that broke since one played its full turn
  let lastFailed = false;
  let restUntil = -Infinity;
  let units = 0; // bars since the last change
  let lastBars = Number.NaN;
  let lastClock = Number.NaN;
  let tickTime = Number.NaN;
  let lastTickAt = -Infinity;
  let watchTimer = null;
  let shownSig = '';
  let destroyed = false;
  const stats = { cuts: 0, turns: 0, loads: 0, failed: 0 };

  const panel = buildClipPanel({ el, selectField, section });

  /** A fresh start: no failure count, rest or "no clips" note carries over. */
  function clearBackoff() {
    failures = 0;
    activeErrors = 0;
    lastFailed = false;
    manualFailed = false;
    restUntil = -Infinity;
    queueRetryAt = -Infinity;
    noClips = false;
  }

  /* ---- Saving ---- */
  // While a profile's settings are applied (applySettings), nothing is
  // written back; while we save, the echo back from state.js is ignored.
  let syncingSettings = false;
  const saveSettings = (partial) => {
    if (syncingSettings) return;
    syncingSettings = true;
    try { storeSettings(partial); } finally { syncingSettings = false; }
  };
  const saveSaved = () => saveSettings({ visualizerClipSaved: saved.map(compactClip) });
  const saveHidden = () => saveSettings({ visualizerClipHidden: hidden.slice() });

  /* ---- The decks and the renderer, made when first wanted ---- */
  function ensureDecks() {
    if (decks || destroyed) return decks;
    decks = makeDecks({
      doc,
      resolveStream: (clip, options) => resolveFn(clip, options),
      expireMedia: (id, grace) => expire(id, grace, { keepalive: true, ownConnection: true }),
      releaseComputer,
      onStatus: deckStatus,
      onClipActive: (clip) => {
        shownActive = false;
        if (clip) {
          manualFailed = false;
          rollShuffles();
        }
        render();
      },
      timers: { setTimeout: setTimer, clearTimeout: clearTimer, now: clock },
      random,
    });
    return decks;
  }
  function deckStatus(kind) {
    if (kind === 'failed') {
      failures += 1;
      stats.failed += 1;
      lastFailed = true;
      if (failures >= CLIP_FAILS_BEFORE_REST) {
        failures = 0;
        restUntil = clock() + CLIP_FAIL_REST_MS;
      }
      if (wantCut && !manualLoad && mode !== 'scenes' && canPlay() && !rendererFailed) pump();
    } else if (kind === 'ready') {
      failures = 0;
      lastFailed = false;
      stats.loads += 1;
      if (manualLoad) {
        // playClip handles showing or cutting the clip it asked for.
      } else if (wantCut) cut();
      else if (!visible && (mode === 'clips' || mode === 'blend') && decks?.activeReady && canPlay()) show();
      else if (!visible && (mode === 'clips' || mode === 'blend') && !decks?.activeReady && decks?.stagedReady && canPlay()) cut();
    } else if (kind === 'active-error') {
      // The clip drawn broke while it played (the decks already let go of
      // it): the scene shows, and deck B (or the next load) takes over.
      const wasVisible = visible;
      visible = false;
      cancelPicture();
      stats.failed += 1;
      lastFailed = true;
      activeErrors += 1;
      if (activeErrors >= CLIP_FAILS_BEFORE_REST) {
        // The same clip(s) keep breaking: a rest, never a busy loop.
        activeErrors = 0;
        restUntil = clock() + CLIP_FAIL_REST_MS;
      }
      if (mode !== 'scenes' && canPlay() && !rendererFailed) {
        if (decks?.stagedReady && (wasVisible || mode !== 'mix')) cut();
        else pump();
      }
      redraw();
    }
    render();
  }
  function ensureRenderer() {
    if (renderer || rendererFailed || destroyed) return renderer;
    const gl = glOf();
    if (!gl) return null;
    try {
      renderer = makeRenderer({ gl, mode: glMode });
    } catch (error) {
      console.error('visualizer clips could not be drawn:', error);
      rendererFailed = true;
      resetPlayback();
    }
    return renderer;
  }

  /* ---- What plays next ---- */
  const isHidden = (id) => hidden.includes(id);
  function savedPlayable() {
    return saved.filter((clip) => !isHidden(clip.id));
  }
  /** The next clip to load into deck B, or null (none yet: Free-Flow asks
   *  for more). */
  function nextCandidate() {
    const activeId = decks?.activeClip?.id ?? null;
    const list = pool === 'saved' ? savedPlayable() : [];
    if (list.length) {
      if (list.length === 1 && list[0].id === activeId) return null;
      for (let tries = 0; tries < list.length; tries += 1) {
        savedAt = (savedAt + 1) % list.length;
        if (list[savedAt].id !== activeId) return list[savedAt];
      }
      return null;
    }
    while (queue.length) {
      const clip = queue.shift();
      if (!isHidden(clip.id) && clip.id !== activeId) return clip;
    }
    refill();
    return null;
  }
  /** What the search is asked: the chosen sources (and, for older search
   *  code, the single source they amount to), the words, the hidden ids. */
  function searchOptions(signal) {
    return {
      sources: sources.slice(), source: legacySource(), query, hidden, limit: 24, signal,
    };
  }
  /** Free-Flow asks the search for more (the last search's words and sources). */
  function refill() {
    if (queueAbort || searchAbort || destroyed || clock() < queueRetryAt) return;
    const controller = new AbortController();
    const options = searchOptions(controller.signal);
    queueAbort = controller;
    render();
    Promise.resolve()
      .then(() => searchFn(options))
      .then((list) => {
        if (queueAbort !== controller || destroyed) return;
        const activeId = decks?.activeClip?.id;
        const fresh = (Array.isArray(list) ? list : []).filter((clip) => !isHidden(clip.id) && clip.id !== activeId);
        queue = shuffled(fresh, random);
        noClips = fresh.length === 0;
        if (noClips) {
          wantCut = false;
          queueRetryAt = clock() + CLIP_SEARCH_RETRY_MS;
        } else pump(); // start loading now, not on the next frame
      })
      .catch(() => {
        if (queueAbort !== controller || destroyed) return;
        noClips = true;
        wantCut = false;
        queueRetryAt = clock() + CLIP_SEARCH_RETRY_MS;
      })
      .finally(() => {
        if (queueAbort === controller) queueAbort = null;
        render();
      });
  }
  /** Deck B is kept loaded with the next clip. */
  function pump() {
    if (!decks || destroyed || mode === 'scenes' || !canPlay() || rendererFailed) return;
    if (decks.loading || decks.stagedReady || clock() < restUntil) return;
    const clip = nextCandidate();
    if (!clip) return;
    decks.loadClip(clip).catch(() => {});
    render();
  }

  /* ---- Changes of picture ---- */
  function cancelPicture() {
    pictureVersion += 1;
    picturePending = false;
  }
  function changePicture(apply) {
    const version = ++pictureVersion;
    picturePending = true;
    pendingSince = clock();
    change(() => {
      if (version !== pictureVersion) return;
      // Settled either way: a change that cannot be made now never blocks
      // the next show or cut.
      picturePending = false;
      if (destroyed || !canPlay()) return;
      apply();
      redraw();
      if (wantCut && !picturePending && !manualLoad && decks?.stagedReady && mode !== 'scenes' && !destroyed && canPlay()) {
        cut({ forceNext: true });
      }
    });
  }
  function cut({ forceNext = false } = {}) {
    if (!canPlay() || rendererFailed) return;
    if (picturePending) {
      wantCut = true;
      if (!decks?.stagedReady) pump();
      return;
    }
    if (!decks?.stagedReady) {
      if (!forceNext && !visible && decks?.activeReady) {
        wantCut = false;
        show();
        return;
      }
      const list = pool === 'saved' ? savedPlayable() : [];
      if (list.length === 1 && list[0].id === decks?.activeClip?.id) return;
      wantCut = true;
      pump();
      return;
    }
    const readyClip = decks.stagedClip;
    wantCut = false;
    units = 0;
    changePicture(() => {
      if (decks?.stagedClip !== readyClip) return;
      if (decks.promoteStaged()) {
        stats.cuts += 1;
        renderer?.noteCut();
      }
      if (mode !== 'scenes' && decks.activeReady) {
        visible = shownActive = true;
        if (clock() - lastTickAt <= CLIP_IDLE_PAUSE_MS) decks.resume();
      }
      units = 0;
      render();
    });
  }
  /** The clip in deck A is shown (through a change of picture), once. */
  function show() {
    if (visible || picturePending) return;
    changePicture(() => {
      if (mode !== 'scenes' && decks?.activeReady) {
        visible = shownActive = true;
        units = 0;
        // Frames advance at once (a promoted or paused deck), unless the
        // picture is held (no live frames: a still preview from Play).
        if (clock() - lastTickAt <= CLIP_IDLE_PAUSE_MS) decks.resume();
        render();
      }
    });
  }
  /** Mix: a scene gives way to a clip that is ready, or a clip to the scene. */
  function turn() {
    if (picturePending) return;
    if (visible) {
      stats.turns += 1;
      units = 0;
      changePicture(() => {
        visible = false;
        decks?.pause();
        render();
      });
      return;
    }
    if (!shownActive && decks?.activeReady) {
      stats.turns += 1;
      show();
    } else if (decks?.stagedReady) {
      stats.turns += 1;
      cut();
    } else if (decks?.activeReady) {
      stats.turns += 1;
      units = 0;
      show();
    }
  }

  /* ---- The tab's frames ---- */
  function startWatch() {
    if (watchTimer !== null || destroyed) return;
    watchTimer = setTimer(function check() {
      watchTimer = null;
      if (destroyed || mode === 'scenes') return;
      if (clock() - lastTickAt > CLIP_IDLE_PAUSE_MS) decks?.pause();
      watchTimer = setTimer(check, WATCH_MS);
    }, WATCH_MS);
  }
  function stopWatch() {
    if (watchTimer !== null) clearTimer(watchTimer);
    watchTimer = null;
  }

  function cancelRefill() {
    queueAbort?.abort();
    queueAbort = null;
  }
  function suspend() {
    cancelPicture();
    cancelRefill();
    stopWatch();
    wantCut = false;
    if (decks?.loading) decks.dropStaged();
    decks?.pause();
    lastBars = lastClock = tickTime = Number.NaN;
  }
  function resetPlayback() {
    suspend();
    searchAbort?.abort();
    manualLoad = null;
    manualFailed = false;
    visible = false;
    decks?.reset();
    render();
  }

  /** One frame of the tab (index.js drawFrame): the bar count, loading
   *  ahead, the cuts and turns. Once per frame (a redraw is skipped). */
  function tick(state, { bars: barCount = Number.NaN, reducedMotion = false } = {}) {
    if (destroyed || !state || !canPlay()) return;
    const held = Boolean(state.still || reducedMotion);
    if (mode === 'scenes') {
      lastTickAt = held ? -Infinity : clock();
      return;
    }
    if (rendererFailed) return;
    if (state.time === tickTime) return;
    tickTime = state.time;
    // A still picture (before the notice is accepted, paused, reduced
    // motion): the clip holds still too, and nothing new is fetched.
    if (held) {
      lastTickAt = -Infinity;
      decks?.pause();
      lastBars = lastClock = Number.NaN;
      return;
    }
    const now = clock();
    lastTickAt = now;
    // A change of picture that never came back (the tab's transition
    // dropped it) must not keep every later show and cut waiting.
    if (picturePending && now - pendingSince > CLIP_PICTURE_STUCK_MS) cancelPicture();
    ensureDecks();
    startWatch();
    if (visible) decks.resume();
    else decks.pause();
    // Bars since the last change: the music's bar clock, else time.
    let step = 0;
    const count = Number(barCount);
    if (Number.isFinite(count) && Number.isFinite(lastBars)) {
      if (count > lastBars && count - lastBars < 4) step = count - lastBars;
    } else if (!Number.isFinite(count) && Number.isFinite(lastClock)) {
      step = Math.min(1, (now - lastClock) / (1000 * FALLBACK_BAR_S));
    }
    lastBars = count;
    lastClock = now;
    units += step;
    if (!manualLoad) {
      pump();
      if (mode === 'clips' || mode === 'blend') {
        if (!visible && decks.activeReady) show();
        else if (!visible && decks.stagedReady && !picturePending) {
          // Nothing in deck A (emptied or broken) but deck B is ready: it
          // takes over now, never a scene waiting forever.
          cut();
        } else if (visible && !decks.activeReady) {
          // The drawn clip went (a source change, an error): the scene holds
          // until the next one is ready.
          visible = false;
          if (decks.stagedReady && !picturePending) cut();
          else pump();
        }
        if (wantCut && decks.stagedReady) cut();
        else if (!wantCut && units >= bars && visible) {
          units = 0;
          activeErrors = 0;
          cut();
        }
      } else if (mode === 'mix') {
        if (wantCut && decks.stagedReady) cut();
        if (!wantCut && units >= bars) turn();
      }
    }
    const sig = `${decks.activeClip?.id || ''}|${decks.loading}|${decks.loadingClip?.id || ''}|${statusNow()}`;
    if (sig !== shownSig) render();
  }

  /** The clip is drawn this frame instead of the scene. */
  function shouldDrawClip() {
    return Boolean(!destroyed && mode !== 'scenes' && mode !== 'blend' && visible && !rendererFailed && decks?.activeReady);
  }
  /** Blend: the clip is laid over the scene drawn just before (the scene
   *  is drawn first, so this stays false for shouldDrawClip). */
  function shouldBlendClip() {
    return Boolean(!destroyed && mode === 'blend' && visible && !rendererFailed && decks?.activeReady);
  }

  /** Draws the clip into `target` (the FX chain's framebuffer, or null for
   *  the screen). False when nothing was drawn (the scene is drawn instead). */
  function draw(state, target = null) {
    if (!shouldDrawClip()) return false;
    return paint(state, target, null);
  }
  /** Blend: the framebuffer the scene is to be drawn into this frame (the
   *  renderer's scene backing, at the drawing size), or null (not Blend, no
   *  clip frame ready, no backing): the scene is then drawn straight to its
   *  target and nothing else is spent. The clip's frame is uploaded first,
   *  so drawBlend has one. */
  function blendSceneTarget() {
    if (!shouldBlendClip()) return null;
    const drawer = ensureRenderer();
    if (!drawer || typeof drawer.beginBlendScene !== 'function') return null;
    if (!drawer.upload(decks.activeVideo, decks.frameVersion)) return null;
    const dims = size() || {};
    return drawer.beginBlendScene(dims.width, dims.height) || null;
  }
  /** Blend: the clip composited over the scene drawn into the backing
   *  (blendSceneTarget), into `target`. When the clip cannot be drawn, the
   *  scene is copied as it is, so the frame is never left empty. */
  function drawBlend(state, target = null) {
    const drawer = renderer;
    let drawn = false;
    try {
      if (shouldBlendClip()) drawn = paint(state, target, { mode: activeBlend, amount: blendAmount / 100 });
    } catch (error) {
      console.error('visualizer clip blend failed:', error);
    }
    if (drawn) return true;
    const dims = size() || {};
    return Boolean(drawer?.copyScene?.(target, dims.width, dims.height));
  }
  function paint(state, target, over) {
    const drawer = ensureRenderer();
    if (!drawer) return false;
    if (!drawer.upload(decks.activeVideo, decks.frameVersion)) return false;
    const dims = size() || {};
    const time = Number(state?.time) || 0;
    const moving = !state?.still;
    // A slow Ken Burns zoom and drift across the frame, punched by the
    // sub-bass zoom the scenes get.
    const ken = moving ? 1.08 + 0.05 * Math.sin(time * 0.045) : 1.08;
    const punch = state?.zoom > 0 ? state.zoom : 1;
    const pan = moving ? [Math.sin(time * 0.031), Math.cos(time * 0.023)] : [0, 0];
    const bar = Number.isFinite(lastBars) ? lastBars : time / FALLBACK_BAR_S;
    return drawer.draw(target, {
      width: dims.width,
      height: dims.height,
      time,
      dt: moving ? Number(state?.dt) || 0 : 0,
      style: CLIP_STYLES[activeStyle]?.index ?? 1,
      fit: CLIP_FITS[activeFit]?.index ?? 0,
      zoom: ken * punch,
      pan,
      audio: state?.audio,
      beat: state?.beat,
      trip: (bar * 0.0625 + time * 0.01) % 1,
      luma: decks.activeLuma,
      blend: over,
    });
  }

  /** The HUD's Next follows the picture sequence of the selected mode. */
  function next() {
    if (destroyed || mode === 'scenes' || mode === 'blend' || (mode === 'mix' && !visible)) return false;
    if (mode === 'mix') {
      wantCut = false;
      turn();
      return true;
    }
    nextClip();
    return true;
  }
  function nextClip() {
    if (destroyed || mode === 'scenes' || !canPlay()) return;
    if (rendererFailed && glOf()) rendererFailed = false;
    if (rendererFailed) return;
    clearBackoff();
    manualLoad = null;
    ensureDecks();
    units = 0;
    if (decks.stagedReady) {
      cancelPicture();
      cut({ forceNext: true });
    } else {
      if (decks.loading) decks.dropStaged();
      const list = pool === 'saved' ? savedPlayable() : [];
      if (!(list.length === 1 && list[0].id === decks.activeClip?.id)) {
        wantCut = true;
        pump();
      }
    }
    wake();
    render();
  }

  /* ---- Settings from the panel ---- */
  function setMode(id) {
    if (!VISUALIZER_CLIP_MODES.includes(id) || id === mode || destroyed) return;
    cancelPicture();
    // The scene backing is only kept while Blend is chosen.
    if (mode === 'blend') renderer?.releaseBlendScene?.();
    mode = id;
    saveSettings({ visualizerClipMode: mode });
    units = 0;
    lastBars = lastClock = tickTime = Number.NaN;
    wantCut = false;
    manualLoad = null;
    // A renderer that failed is tried again on a fresh choice (while the
    // graphics context is there).
    if (rendererFailed && glOf()) rendererFailed = false;
    if (mode === 'scenes') {
      visible = false;
      cancelRefill();
      decks?.reset();
      stopWatch();
      lastFailed = false;
      manualFailed = false;
    } else {
      clearBackoff();
      ensureDecks();
      if (mode === 'clips' || mode === 'blend') {
        if (decks?.activeReady && canPlay()) {
          const wasVisible = visible;
          show();
          if (wasVisible) decks.resume();
        } else if (decks?.stagedReady && canPlay()) cut();
        else if (canPlay()) pump();
      } else if (mode === 'mix' && canPlay()) pump();
      wake();
    }
    render();
    redraw();
  }
  // Choosing Shuffle rolls a fresh one at once (not the one showing).
  function setStyle(id) {
    if (!VISUALIZER_CLIP_STYLE_CHOICES.includes(id) || id === style) return;
    style = id;
    activeStyle = id === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_STYLES, activeStyle) : id;
    saveSettings({ visualizerClipStyle: style });
    render();
    redraw();
  }
  function setFit(id) {
    if (!VISUALIZER_CLIP_FIT_CHOICES.includes(id) || id === fit) return;
    fit = id;
    activeFit = id === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_FITS, activeFit) : id;
    saveSettings({ visualizerClipFit: fit });
    render();
    redraw();
  }
  function setBlend(id) {
    if (!VISUALIZER_CLIP_BLEND_CHOICES.includes(id) || id === blend) return;
    blend = id;
    activeBlend = id === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_BLENDS, activeBlend) : id;
    saveSettings({ visualizerClipBlend: blend });
    render();
    redraw();
  }
  /** `save: false`: the slider is being dragged (drawn live, saved on release). */
  function setBlendAmount(value, { save = true } = {}) {
    const amount = normalizeVisualizerClipBlendAmount(value);
    if (amount === blendAmount && !save) return;
    if (save) saveSettings({ visualizerClipBlendAmount: amount });
    if (amount === blendAmount) return;
    blendAmount = amount;
    render();
    redraw();
  }
  function setPool(id) {
    if (!VISUALIZER_CLIP_POOLS.includes(id) || id === pool) return;
    pool = id;
    savedAt = -1;
    clearBackoff();
    saveSettings({ visualizerClipPool: pool });
    if (!manualLoad && !picturePending) decks?.dropStaged();
    if (mode !== 'scenes' && canPlay()) {
      ensureDecks();
      pump();
    }
    wake();
    render();
  }
  function setBars(value) {
    const number = Number(value);
    if (!VISUALIZER_CLIP_BARS.includes(number) || number === bars) return;
    bars = number;
    saveSettings({ visualizerClipBars: bars });
    render();
  }
  /** The sources searched become `list` (normalized; never none). */
  function setSources(list) {
    if (destroyed) return;
    const next = normalizeVisualizerClipSources(list);
    if (next.length === sources.length && next.every((id, index) => id === sources[index])) {
      render();
      return;
    }
    sources = next;
    clearBackoff();
    cancelRefill();
    searchAbort?.abort();
    searchAbort = null;
    searching = false;
    results = [];
    searchNote = '';
    // A clip from a source no longer searched goes, so the new choice shows
    // at once (My Clips plays its own list whatever is searched: it stays).
    if (pool !== 'saved' && decks?.activeClip && !sources.includes(decks.activeClip.source)) {
      cancelPicture();
      visible = false;
      decks.dropActive();
    }
    resetSearchQueue();
    saveSettings({ visualizerClipSources: sources.slice(), visualizerClipSource: legacySource() });
    if (mode !== 'scenes' && canPlay()) {
      ensureDecks();
      pump();
    }
    wake();
    render();
  }
  /** "Search in": source `id` on or off; the last one on stays on. */
  function toggleSource(id) {
    if (!VISUALIZER_CLIP_SOURCE_IDS.includes(id) || destroyed) return;
    if (sources.includes(id)) {
      if (sources.length === 1) {
        render();
        return;
      }
      setSources(sources.filter((other) => other !== id));
    } else setSources([...sources, id]);
  }
  /** One source alone ('all': the default sources), for older callers. */
  function setSource(id) {
    if (id === 'all') setSources(DEFAULT_VISUALIZER_CLIP_SOURCES.slice());
    else if (VISUALIZER_CLIP_SOURCE_IDS.includes(id)) setSources([id]);
  }
  function resetSearchQueue() {
    queue = [];
    queueRetryAt = -Infinity;
    noClips = false;
    if (!manualLoad && !picturePending && (pool === 'search' || !savedPlayable().length)) decks?.dropStaged();
  }
  /** Searches `words` in the chosen source; the answers are listed and
   *  become Free-Flow's clips. */
  function search(words) {
    if (destroyed) return Promise.resolve([]);
    query = String(words || '').trim().slice(0, 120);
    manualFailed = false;
    saveSettings({ visualizerClipQuery: query, visualizerClipSources: sources.slice(), visualizerClipSource: legacySource() });
    cancelRefill();
    resetSearchQueue();
    searchAbort?.abort();
    const controller = new AbortController();
    const options = searchOptions(controller.signal);
    searchAbort = controller;
    searching = true;
    searchNote = '';
    render();
    return Promise.resolve()
      .then(() => searchFn(options))
      .then((list) => {
        if (searchAbort !== controller || destroyed) return results;
        results = (Array.isArray(list) ? list : []).filter((clip) => !isHidden(clip.id));
        searchNote = results.length ? '' : CLIP_TEXT.noResults;
        queue = shuffled(results, random);
        noClips = results.length === 0;
        queueRetryAt = noClips ? clock() + CLIP_SEARCH_RETRY_MS : -Infinity;
        return results;
      })
      .catch((error) => {
        if (searchAbort !== controller || destroyed || error?.name === 'AbortError') return results;
        searchNote = CLIP_TEXT.searchFailed;
        return results;
      })
      .finally(() => {
        if (searchAbort === controller) {
          searchAbort = null;
          searching = false;
          wake();
        }
        render();
      });
  }
  /** Plays `clip` now (Scenes switches to Clips first). Resolves true when
   *  it is shown. */
  function playClip(clip) {
    if (!clip || destroyed || isHidden(clip.id) || !canPlay()) return Promise.resolve(false);
    if (rendererFailed && glOf()) rendererFailed = false;
    if (rendererFailed) return Promise.resolve(false);
    clearBackoff();
    if (mode === 'scenes') {
      // Clips, without setMode's background load (this clip loads instead).
      mode = 'clips';
      saveSettings({ visualizerClipMode: mode });
      lastBars = lastClock = tickTime = Number.NaN;
    }
    ensureDecks();
    wake();
    cancelPicture();
    units = 0;
    wantCut = false;
    if (!visible) decks.pause();
    decks.dropStaged();
    if (decks.activeClip?.id === clip.id) {
      if (visible) {
        if (clock() - lastTickAt <= CLIP_IDLE_PAUSE_MS) decks.resume();
        redraw();
        render();
      } else {
        show();
      }
      return Promise.resolve(true);
    }
    const request = {};
    manualLoad = request;
    const loading = decks.loadClip(clip, { manual: true });
    render();
    return loading.then((ok) => {
      if (manualLoad !== request || destroyed || mode === 'scenes' || !canPlay()) return false;
      manualLoad = null;
      if (!ok) {
        manualFailed = true;
        render();
        return false;
      }
      manualFailed = false;
      units = 0;
      cancelPicture();
      // Nothing was playing: it went straight to deck A.
      if (decks.activeClip?.id === clip.id) show();
      else cut({ forceNext: true });
      wake();
      redraw();
      render();
      return true;
    }, () => {
      if (manualLoad === request) {
        manualLoad = null;
        if (!destroyed && mode !== 'scenes') manualFailed = true;
        render();
      }
      return false;
    }).finally(() => {
      if (manualLoad === request) {
        manualLoad = null;
        render();
      }
    });
  }
  function play(index) {
    return playClip(results[index]);
  }
  function playSaved(index) {
    const list = saved;
    if (!list[index]) return Promise.resolve(false);
    savedAt = savedPlayable().findIndex((clip) => clip.id === list[index].id);
    return playClip(list[index]);
  }
  /** Adds clip `clip` to My Clips, or takes it off. */
  function toggleSaved(clip) {
    if (!clip) return;
    if (saved.some((item) => item.id === clip.id)) saved = saved.filter((item) => item.id !== clip.id);
    else if (saved.length < VISUALIZER_CLIP_SAVED_MAX) saved = normalizeVisualizerClipSaved([...saved, compactClip(clip)]);
    saveSaved();
    render();
  }
  function add(index) { toggleSaved(results[index]); }
  function remove(index) {
    if (!saved[index]) return;
    saved = saved.filter((_, at) => at !== index);
    saveSaved();
    render();
  }
  function saveActive() { toggleSaved(decks?.activeClip || null); }
  /** The clip playing never comes back; the next one follows. */
  function hide() {
    const id = decks?.activeClip?.id;
    if (!id) return;
    hidden = normalizeVisualizerClipHidden([...hidden, id]);
    saveHidden();
    if (saved.some((item) => item.id === id)) {
      saved = saved.filter((item) => item.id !== id);
      saveSaved();
    }
    queue = queue.filter((clip) => clip.id !== id);
    results = results.filter((clip) => clip.id !== id);
    cancelPicture();
    manualFailed = false;
    units = 0;
    visible = false;
    decks.dropActive();
    if (decks.stagedReady) cut();
    else {
      wantCut = mode !== 'mix';
      pump();
      redraw();
    }
    render();
  }

  /** A profile's settings (a reset, another window) shown without writing
   *  them back. Back to Scenes gives every clip, search and load back. */
  function applySettings(settings) {
    if (destroyed || !settings || syncingSettings) return;
    syncingSettings = true;
    try {
      setStyle(normalizeVisualizerClipStyle(settings.visualizerClipStyle));
      setFit(normalizeVisualizerClipFit(settings.visualizerClipFit));
      setBlend(normalizeVisualizerClipBlend(settings.visualizerClipBlend));
      setBlendAmount(settings.visualizerClipBlendAmount);
      setPool(VISUALIZER_CLIP_POOLS.includes(settings.visualizerClipPool) ? settings.visualizerClipPool : 'search');
      setBars(VISUALIZER_CLIP_BARS.includes(Number(settings.visualizerClipBars)) ? Number(settings.visualizerClipBars) : 16);
      const nextSaved = normalizeVisualizerClipSaved(settings.visualizerClipSaved);
      if (JSON.stringify(nextSaved.map((clip) => clip.id)) !== JSON.stringify(saved.map((clip) => clip.id))) {
        saved = nextSaved;
        savedAt = -1;
      }
      hidden = normalizeVisualizerClipHidden(settings.visualizerClipHidden);
      results = results.filter((clip) => !isHidden(clip.id));
      queue = queue.filter((clip) => !isHidden(clip.id));
      const nextQuery = typeof settings.visualizerClipQuery === 'string' ? settings.visualizerClipQuery.trim().slice(0, 120) : '';
      if (nextQuery !== query) {
        query = nextQuery;
        panel.input.value = query;
        searchAbort?.abort();
        searchAbort = null;
        searching = false;
        searchNote = '';
        results = [];
        cancelRefill();
        resetSearchQueue();
      }
      setSources(normalizeVisualizerClipSources(settings.visualizerClipSources, settings.visualizerClipSource));
      const nextMode = VISUALIZER_CLIP_MODES.includes(settings.visualizerClipMode) ? settings.visualizerClipMode : 'scenes';
      if (nextMode !== mode) {
        setMode(nextMode);
        if (mode === 'scenes') {
          searchAbort?.abort();
          searchAbort = null;
          searching = false;
          searchNote = '';
          results = [];
          queue = [];
          visible = false;
          decks?.reset();
        }
      } else if (decks?.activeClip && isHidden(decks.activeClip.id)) {
        cancelPicture();
        visible = false;
        decks.dropActive();
        if (mode !== 'scenes' && canPlay()) pump();
      }
      render();
    } finally {
      syncingSettings = false;
    }
  }

  /* ---- The panel ---- */
  function statusNow() {
    if (mode === 'scenes' && !decks?.loading) return '';
    if (rendererFailed) return 'noGraphics';
    if ((manualLoad || wantCut) && decks?.loading) return 'loading';
    if (wantCut && queueAbort) return 'waiting';
    if (manualFailed) return 'playFailed';
    if (decks?.activeClip) return '';
    if (lastFailed) return 'failed';
    if (decks?.loading) return 'loading';
    if (queueAbort) return 'waiting';
    if (noClips) return 'none';
    return '';
  }
  function render() {
    if (destroyed) return;
    const active = decks?.activeClip || null;
    const status = statusNow();
    shownSig = `${active?.id || ''}|${Boolean(decks?.loading)}|${decks?.loadingClip?.id || ''}|${status}`;
    showClipPanel(panel, {
      mode,
      style,
      blend,
      blendAmount,
      pool,
      bars,
      sources,
      query,
      saved,
      results,
      searching,
      searchNote,
      active,
      visible,
      status,
      loadingTitle: status === 'loading' ? (decks?.loadingClip?.title || '') : '',
      fit,
      isActiveSaved: Boolean(active && saved.some((item) => item.id === active.id)),
    });
    summarize('clips', clipSummary(mode, style, { blend, rolled: { style: activeStyle, blend: activeBlend } }));
  }
  panel.input.value = query;
  wireClipPanel(panel, listen, {
    mode: setMode,
    style: setStyle,
    fit: setFit,
    blend: setBlend,
    blendAmount: setBlendAmount,
    pool: setPool,
    bars: setBars,
    toggleSource,
    search,
    next: nextClip,
    save: saveActive,
    hide,
    play,
    add,
    playSaved,
    remove,
  });
  render();

  return {
    panel,
    stats,
    tick,
    draw,
    shouldDrawClip,
    shouldBlendClip,
    blendSceneTarget,
    drawBlend,
    next,
    setMode,
    setStyle,
    setFit,
    setBlend,
    setBlendAmount,
    setPool,
    setBars,
    setSource,
    setSources,
    toggleSource,
    applySettings,
    search,
    play,
    playClip,
    playSaved,
    add,
    remove,
    save: saveActive,
    hide,
    get mode() { return mode; },
    get needsFrames() { return !destroyed && !rendererFailed && mode !== 'scenes'; },
    get style() { return style; },
    get fit() { return fit; },
    get blend() { return blend; },
    get activeStyle() { return activeStyle; },
    get activeFit() { return activeFit; },
    get activeBlend() { return activeBlend; },
    get blendAmount() { return blendAmount; },
    get pool() { return pool; },
    get bars() { return bars; },
    get sources() { return sources.slice(); },
    get source() { return legacySource(); },
    get query() { return query; },
    get saved() { return saved; },
    get hidden() { return hidden; },
    get results() { return results; },
    get queue() { return queue; },
    get decks() { return decks; },
    get renderer() { return renderer; },
    get showingClip() { return shouldDrawClip(); },
    get visible() { return visible; },
    get status() { return statusNow(); },
    suspend,
    resetPlayback,
    resume() { if (visible) decks?.resume(); },
    /** The graphics context went: the renderer is made again once it is back. */
    contextLost() {
      suspend();
      renderer?.contextLost();
      renderer = null;
      rendererFailed = false;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopWatch();
      searchAbort?.abort();
      cancelRefill();
      decks?.destroy();
      renderer?.destroy();
      decks = null;
      renderer = null;
    },
  };
}
