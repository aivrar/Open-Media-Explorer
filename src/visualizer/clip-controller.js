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
 * Show upgrade phase 4: a clip cut may instead be a clean cut or a short
 * burst of TV tuning static (Clip change; both through the flash budget,
 * both a smooth fade under reduced motion), Blend may cut the scene out with
 * the clip's silhouette (Silhouette mask), and Bar-Locked Loops replay the
 * same 1, 2 or 4 bars of a clip in time with the music. The Conductor
 * (conductor.js, through setConductor) may hold the bar-timed cuts back
 * during a build-up so they land on the drop.
 *
 * Nothing is made until a clip is wanted. The notice and visibility state
 * pause playback. A held picture can show a still frame from a manual Play.
 */

import {
  DEFAULT_VISUALIZER_CLIP_SOURCES, VISUALIZER_CLIP_BARS, VISUALIZER_CLIP_BLENDS, VISUALIZER_CLIP_BLEND_CHOICES, VISUALIZER_CLIP_FITS,
  VISUALIZER_CLIP_FIT_CHOICES, VISUALIZER_CLIP_LOOPS, VISUALIZER_CLIP_LOOP_CHOICES, VISUALIZER_CLIP_MASKS, VISUALIZER_CLIP_MASK_CHOICES,
  VISUALIZER_CLIP_MODES, VISUALIZER_CLIP_POOLS, VISUALIZER_CLIP_SAVED_MAX, VISUALIZER_CLIP_SHUFFLE,
  VISUALIZER_CLIP_SOURCE_IDS, VISUALIZER_CLIP_STYLES, VISUALIZER_CLIP_STYLE_CHOICES, VISUALIZER_CLIP_TRANSITIONS,
  VISUALIZER_CLIP_TRANSITION_CHOICES, normalizeVisualizerClipBlend,
  normalizeVisualizerClipBlendAmount, normalizeVisualizerClipFit, normalizeVisualizerClipFolder, normalizeVisualizerClipHidden, normalizeVisualizerClipLoop,
  normalizeVisualizerClipMask, normalizeVisualizerClipSaved, normalizeVisualizerClipSources, normalizeVisualizerClipStyle,
  normalizeVisualizerClipTransition,
} from '../lib/visualizer-settings.js';
import { expireMedia } from '../lib/capture-client.js';
import { releaseComputerMedia } from '../lib/computer-client.js';
import { createClipPacksDrawer } from './clip-packs-panel.js';
import { compactClip } from './clip-cards.js';
import { musicVigor } from './mood.js';
import { createClipDecks } from './clip-decks.js';
import { CLIP_FITS, CLIP_MASKS, CLIP_STYLES, createClipRenderer } from './clip-renderer.js';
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
export const FALLBACK_BAR_S = 2;
/** The clip's slow Ken Burns zoom at `time` (s): 1.08, breathing by 0.05 x
 *  `vigor` (mood.js musicVigor) while it moves. */
export function clipKenBurns(time, moving = true, vigor = 1) {
  const raw = Number(time);
  const t = Number.isFinite(raw) ? raw : 0;
  const v = Number.isFinite(vigor) ? Math.max(0, vigor) : 1;
  return moving ? 1.08 + 0.05 * v * Math.sin(t * 0.045) : 1.08;
}
/** The sub-bass punch the clip takes from the scene's zoom (the flash
 *  limiter's, its most): calmed by a vigor under 1, never raised above it. */
export function clipPunch(zoom, vigor = 1) {
  const zoomed = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const v = Number.isFinite(vigor) ? Math.max(0, Math.min(1, vigor)) : 1;
  return 1 + (zoomed - 1) * v;
}
/** Bar-Locked Loops: clips shorter than this play on unlooped (s); a loop
 *  shorter than CLIP_LOOP_MIN_S is not made; it ends this far before the
 *  clip's own end; and two jumps back are at least this far apart (ms). */
export const CLIP_LOOP_MIN_CLIP_S = 3;
export const CLIP_LOOP_MIN_S = 0.75;
export const CLIP_LOOP_END_MARGIN_S = 0.25;
export const CLIP_LOOP_SEEK_COOLDOWN_MS = 300;

/** One bar's length for a Bar-Locked Loop (s): from a sure tempo, 1..4 s;
 *  else FALLBACK_BAR_S. */
export function clipLoopBarSeconds(music) {
  const bpm = Number(music?.bpm);
  const sure = Boolean(music) && music.live !== false && Number(music.confidence) > 0 && bpm > 0;
  return sure ? Math.min(4, Math.max(1, (60 / bpm) * 4)) : FALLBACK_BAR_S;
}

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
 * @param {(apply) => void} [options.instantChange]  a clean cut or a static
 *        burst: at once when the flash budget has room, else as `change`
 * @param {() => void} [options.redraw]  draws a held picture again
 * @param {() => object | null} [options.music]  the music's readings (the
 *        tempo of a Bar-Locked Loop; tick's own `music` comes first)
 * @param {(nowSec) => boolean} [options.flashRoom]  the page's flash budget
 *        has room (asked again when a clip that took a while to load is
 *        about to burst in with static: none, and it fades in instead)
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
  instantChange = (apply) => apply(),
  redraw = () => {},
  wake = () => {},
  canPlay = () => true,
  music: musicOf = () => null,
  flashRoom = null,
  random = Math.random,
  deps = {},
} = {}) {
  const searchFn = deps.searchClips || (async (options) => (await import('./clip-search.js')).searchClips(options));
  const resolveFn = deps.resolveClipStream || (async (clip, options) => (await import('./clip-search.js')).resolveClipStream(clip, options));
  const makeDecks = deps.createClipDecks || createClipDecks;
  const makeRenderer = deps.createClipRenderer || createClipRenderer;
  const expire = deps.expireMedia || expireMedia;
  const releaseComputer = deps.releaseComputerMedia || releaseComputerMedia;
  const loadManifest = deps.loadClipManifest || (async (options) => (await import('./clip-search.js')).loadClipManifest(options));
  const loadBuiltin = deps.loadBuiltinClipManifest || (async (options) => (await import('./clip-search.js')).loadBuiltinClipManifest(options));
  const releaseBuiltin = deps.releaseBuiltinMedia || (async (token) => (await import('./clip-search.js')).releaseBuiltinMedia(token));
  const releaseFolder = deps.releaseFolderMedia || (async (token) => (await import('./clip-search.js')).releaseFolderMedia(token));

  let mode = VISUALIZER_CLIP_MODES.includes(extras.visualizerClipMode) ? extras.visualizerClipMode : 'scenes';
  let style = normalizeVisualizerClipStyle(extras.visualizerClipStyle);
  let blend = normalizeVisualizerClipBlend(extras.visualizerClipBlend);
  let blendAmount = normalizeVisualizerClipBlendAmount(extras.visualizerClipBlendAmount);
  let fit = normalizeVisualizerClipFit(extras.visualizerClipFit);
  let pool = VISUALIZER_CLIP_POOLS.includes(extras.visualizerClipPool) ? extras.visualizerClipPool : 'search';
  let bars = VISUALIZER_CLIP_BARS.includes(extras.visualizerClipBars) ? extras.visualizerClipBars : 16;
  let sources = normalizeVisualizerClipSources(extras.visualizerClipSources, extras.visualizerClipSource);
  let folder = normalizeVisualizerClipFolder(extras.visualizerClipFolder).toLowerCase();
  const libraries = {
    folder: { load: loadManifest },
    builtin: { load: loadBuiltin },
  };
  const hasFolders = () => sources.includes('folder') || sources.includes('builtin');
  let folderSummary = null;
  let mask = normalizeVisualizerClipMask(extras.visualizerClipMask);
  let transition = normalizeVisualizerClipTransition(extras.visualizerClipTransition);
  let loop = normalizeVisualizerClipLoop(extras.visualizerClipLoop);
  /** One of `list` other than `previous` (Shuffle never repeats at once). */
  const roll = (list, previous) => {
    const options = list.filter((id) => id !== previous);
    return options[Math.min(options.length - 1, Math.floor(random() * options.length))] || list[0];
  };
  // The look, framing and blend drawn now (a Shuffle choice's current roll).
  let activeStyle = style === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_STYLES, '') : style;
  let activeFit = fit === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_FITS, '') : fit;
  let activeBlend = blend === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_BLENDS, '') : blend;
  // Shuffle's masks are the real ones (never Off), its loops 1, 2 or 4 bars.
  const MASKS_ON = VISUALIZER_CLIP_MASKS.filter((id) => id !== 'off');
  const LOOPS_ON = VISUALIZER_CLIP_LOOPS.filter((bars) => bars !== 'off');
  let activeMask = mask === VISUALIZER_CLIP_SHUFFLE ? roll(MASKS_ON, '') : mask;
  let activeTransition = transition === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_TRANSITIONS, '') : transition;
  let activeLoop = loop === VISUALIZER_CLIP_SHUFFLE ? roll(LOOPS_ON, '') : loop;
  /** A new clip: every Shuffle choice rolls again. */
  function rollShuffles() {
    if (style === VISUALIZER_CLIP_SHUFFLE) activeStyle = roll(VISUALIZER_CLIP_STYLES, activeStyle);
    if (fit === VISUALIZER_CLIP_SHUFFLE) activeFit = roll(VISUALIZER_CLIP_FITS, activeFit);
    if (blend === VISUALIZER_CLIP_SHUFFLE) activeBlend = roll(VISUALIZER_CLIP_BLENDS, activeBlend);
    if (mask === VISUALIZER_CLIP_SHUFFLE) activeMask = roll(MASKS_ON, activeMask);
    if (loop === VISUALIZER_CLIP_SHUFFLE) activeLoop = roll(LOOPS_ON, activeLoop);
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
  let pictureManual = false; // the change of picture waiting was asked for by hand
  let pendingSince = -Infinity;
  let pictureVersion = 0;
  let manualLoad = null;
  let manualFailed = false;
  let wantCut = false; // a cut is due as soon as deck B is ready
  // Who asked for that cut: { automatic, scale, token } (the bar timer's and
  // the Conductor's are automatic; Next pressed by hand is not). Its static
  // scale is the one allowed when it was asked, kept while the clip loads.
  let cutRequest = null;
  let cutToken = 0;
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
  let conductor = null; // conductor.js (setConductor): build-ups hold cuts back
  let reducedNow = false; // the last tick's reduced motion
  // How lively the drift and the punch are for the music's mood and rhythm
  // (mood.js musicVigor; 1: as before).
  let vigorNow = 1;
  let loopSeekAt = -Infinity;
  let loopPendingSettle = false; // a loop seek is still settling near anchor
  let loopBarMark = Number.NaN; // the musical bar count the loop's pass began at (bar-locked)
  const stats = {
    cuts: 0, turns: 0, loads: 0, failed: 0, staticCuts: 0, cleanCuts: 0, loopSeeks: 0, barLockedSeeks: 0, deferredTicks: 0,
    fadedForBudget: 0, automaticCancelled: 0,
  };
  /** The Conductor holds the bar-timed changes back now (a build-up). */
  const deferred = () => {
    try { return Boolean(conductor?.deferLayer?.('clips')); } catch (_) { return false; }
  };
  /** The static burst's strength the Conductor allows now (0..1). */
  const staticScaleNow = () => {
    const value = Number(conductor?.staticScale ?? 1);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  };
  /** The page's flash budget has room now (none given: it has). */
  const roomNow = () => {
    if (typeof flashRoom !== 'function') return true;
    try { return flashRoom(clock() / 1000) !== false; } catch (_) { return false; }
  };
  /** The cut waiting now was asked for by hand. */
  const manualCut = () => Boolean(cutRequest && !cutRequest.automatic);
  /** A request for the next cut (the latest one wins). */
  function askCut({ automatic = true, staticScale = null } = {}) {
    const scale = Number(staticScale);
    cutToken += 1;
    cutRequest = {
      automatic: automatic !== false,
      scale: staticScale !== null && staticScale !== undefined && Number.isFinite(scale) ? Math.min(1, Math.max(0, scale)) : null,
      token: cutToken,
    };
    return cutRequest;
  }
  /** Hold: an automatic cut still waiting goes (a change of picture it began
   *  too); one asked for by hand stays. */
  function cancelAutomatic() {
    if (wantCut && !manualCut()) {
      wantCut = false;
      cutRequest = null;
      stats.automaticCancelled += 1;
    }
    if (picturePending && !pictureManual) cancelPicture();
  }

  const packsDrawer = createClipPacksDrawer({
    el, listen, onPacksChanged: packsChanged, deps: deps.packs,
  });
  const panel = buildClipPanel({ el, selectField, section, packsDrawer });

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
      releaseFolder,
      releaseBuiltin,
      onStatus: deckStatus,
      onClipActive: (clip) => {
        shownActive = false;
        loopSeekAt = -Infinity;
        loopPendingSettle = false;
        loopBarMark = Number.NaN;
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
    const installed = libraries.builtin.summary?.ids;
    return saved.filter((clip) => !isHidden(clip.id)
      && (clip.source !== 'builtin' || !installed || installed.has(clip.id)));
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
  // Each local source shares one scan between counts, searches and Free-Flow.
  // A filter can span both roots, but the toggles always show individual totals.
  function updateFolders() {
    const counts = new Map();
    let total = 0;
    for (const source of sources) {
      const summary = libraries[source]?.summary;
      if (!summary) continue;
      total += summary.total;
      for (const [id, count] of summary.counts) counts.set(id, (counts.get(id) || 0) + count);
    }
    if (folderSummary?.total !== total || folderSummary.counts.size !== counts.size
        || [...counts].some(([id, count]) => folderSummary.counts.get(id) !== count)) {
      folderSummary = { total, counts };
    }
  }
  function forgetFolder(source, keepSummary = false) {
    const library = libraries[source];
    library.controller?.abort();
    library.promise = null;
    if (!keepSummary) library.summary = null;
  }
  function readFolder(source, signal) {
    signal?.throwIfAborted();
    const library = libraries[source];
    if (library.promise) return library.promise;
    const controller = new AbortController();
    library.controller = controller;
    library.promise = library.load({ signal: controller.signal }).then((manifest) => {
      controller.signal.throwIfAborted();
      const counts = new Map();
      for (const clip of manifest.clips) {
        const id = normalizeVisualizerClipFolder(clip.folder).toLowerCase();
        if (id) counts.set(id, (counts.get(id) || 0) + 1);
      }
      library.summary = { total: manifest.clips.length, counts,
        ids: new Set(manifest.clips.map((clip) => source === 'builtin' ? 'builtin:' + clip.id : clip.id)) };
      updateFolders();
      render();
      return manifest;
    }).catch((error) => {
      if (library.controller === controller) library.promise = null;
      throw error;
    });
    return library.promise;
  }
  function packsChanged({ action, folder: changedFolder }) {
    if (destroyed) return;
    forgetFolder('builtin', true);
    // Drop stale handles even when a saved clip was playing. Keep its saved id.
    discardSearchPlayback((clip) => clip.source === 'builtin'
      && (!changedFolder || clip.id.startsWith('builtin:' + changedFolder + '/')), false);
    clearBackoff();
    if (sources.includes('builtin')) {
      cancelRefill();
      searchAbort?.abort();
      searchAbort = null;
      searching = false;
      results = [];
      resetSearchQueue();
    }
    const scan = readFolder('builtin');
    const personal = sources.includes('folder') ? readFolder('folder') : null;
    void Promise.allSettled([scan, personal]).then(() => {
      if (destroyed || libraries.builtin.promise !== scan) return;
      if (sources.includes('builtin')) {
        if (action === 'removed' && folder === changedFolder) resetUnavailableFolder();
        if (mode !== 'scenes' && canPlay()) ensureDecks();
        void search(query, { refresh: false }).then(pump);
      } else if (pool === 'saved') pump();
    });
    render();
  }
  function resetUnavailableFolder() {
    const enabled = sources.filter((source) => libraries[source]);
    if (!folder || !enabled.length || enabled.some((source) => !libraries[source].summary)
        || folderSummary.counts.has(folder)) return false;
    folder = '';
    saveSettings({ visualizerClipFolder: folder });
    return true;
  }
  /** What the search is asked: the chosen sources (and, for older search
   *  code, the single source they amount to), the words, the hidden ids. */
  function searchOptions(signal) {
    return {
      sources: sources.slice(), source: legacySource(), query, hidden, limit: 24, signal, folder,
      deps: {
        loadClipManifest: () => readFolder('folder', signal),
        loadBuiltinClipManifest: () => readFolder('builtin', signal),
      },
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
          cutRequest = null;
          queueRetryAt = clock() + CLIP_SEARCH_RETRY_MS;
        } else pump(); // start loading now, not on the next frame
      })
      .catch(() => {
        if (queueAbort !== controller || destroyed) return;
        noClips = true;
        wantCut = false;
        cutRequest = null;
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
    pictureManual = false;
  }
  /** `how`: 'smooth' (the guarded fade) or 'instant' (a clean cut or a
   *  static burst: instantChange). `manual`: asked for by hand (Hold keeps
   *  it; the change handed on is marked `automatic` otherwise). */
  function changePicture(apply, how = 'smooth', manual = false) {
    const version = ++pictureVersion;
    picturePending = true;
    pictureManual = Boolean(manual);
    pendingSince = clock();
    const run = () => {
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
    };
    run.automatic = !manual;
    (how === 'instant' ? instantChange : change)(run);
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
        cutRequest = null;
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
    const request = cutRequest;
    wantCut = false;
    cutRequest = null;
    units = 0;
    // Reduced motion: never a static burst or a hard cut, always the fade.
    let how = reducedNow ? 'smooth' : activeTransition;
    // The static allowed when the cut was asked for (a drop's damping holds
    // through a slow load); and the page's flash budget asked again now the
    // clip is ready: full, and it fades in instead of bursting.
    const scale = request?.scale ?? staticScaleNow();
    if (how === 'static' && (scale <= 0 || !roomNow())) {
      how = 'smooth';
      stats.fadedForBudget += 1;
    }
    // Shuffle: the next change is rolled now (the Conductor can see it coming).
    if (transition === VISUALIZER_CLIP_SHUFFLE) activeTransition = roll(VISUALIZER_CLIP_TRANSITIONS, activeTransition);
    changePicture(() => {
      if (decks?.stagedClip !== readyClip) return;
      if (decks.promoteStaged()) {
        stats.cuts += 1;
        renderer?.noteCut();
        if (how === 'static' && renderer?.staticBurst?.(scale)) stats.staticCuts += 1;
        else if (how === 'cut') stats.cleanCuts += 1;
      }
      if (mode !== 'scenes' && decks.activeReady) {
        visible = shownActive = true;
        if (clock() - lastTickAt <= CLIP_IDLE_PAUSE_MS) decks.resume();
      }
      units = 0;
      render();
    }, how === 'smooth' ? 'smooth' : 'instant', Boolean(request && !request.automatic));
  }
  /** The clip in deck A is shown (through a change of picture), once. */
  function show(manual = false) {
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
    }, 'smooth', manual);
  }
  /** Mix: a scene gives way to a clip that is ready, or a clip to the scene. */
  function turn(manual = false) {
    if (picturePending) return;
    if (visible) {
      stats.turns += 1;
      units = 0;
      changePicture(() => {
        visible = false;
        decks?.pause();
        render();
      }, 'smooth', manual);
      return;
    }
    if (!shownActive && decks?.activeReady) {
      stats.turns += 1;
      show(manual);
    } else if (decks?.stagedReady) {
      stats.turns += 1;
      cut();
    } else if (decks?.activeReady) {
      stats.turns += 1;
      units = 0;
      show(manual);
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
    cutRequest = null;
    loopSeekAt = -Infinity;
    loopPendingSettle = false;
    loopBarMark = Number.NaN;
    renderer?.clearStatic?.();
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
   *  ahead, the cuts and turns. Once per frame (a redraw is skipped).
   *  `hold` (vj-controls.js Hold): the clip plays on, no cut or turn by the bar.
   *  `music` (its readings, or a function giving them): the tempo of a
   *  Bar-Locked Loop. */
  function tick(state, {
    bars: barCount = Number.NaN, reducedMotion = false, hold = false, music = null,
  } = {}) {
    if (destroyed || !state || !canPlay()) return;
    reducedNow = Boolean(reducedMotion);
    if (reducedNow) renderer?.clearStatic?.();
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
      loopBarMark = Number.NaN;
      loopPendingSettle = false;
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
    if (hold) units = 0;
    else units += step;
    // Hold: a cut the bar or a drop asked for is let go (by hand stays).
    if (hold && wantCut && !manualCut()) cancelAutomatic();
    // A build-up (the Conductor): the bar count goes on, the cut waits for the drop.
    const waiting = !hold && deferred();
    if (waiting) stats.deferredTicks += 1;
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
        else if (!wantCut && !hold && !waiting && units >= bars && visible) {
          units = 0;
          activeErrors = 0;
          askCut();
          cut();
        }
      } else if (mode === 'mix') {
        if (wantCut && decks.stagedReady) cut();
        if (!wantCut && !hold && !waiting && units >= bars) { askCut(); turn(); }
      }
    }
    const reading = readMusic(music);
    vigorNow = musicVigor(reading);
    if (activeLoop !== 'off') stepLoop(now, reading);
    const sig = `${decks.activeClip?.id || ''}|${decks.loading}|${decks.loadingClip?.id || ''}|${statusNow()}`;
    if (sig !== shownSig) render();
  }

  function readMusic(given) {
    try {
      if (given) return typeof given === 'function' ? given() : given;
      return musicOf();
    } catch (_) {
      return null;
    }
  }
  /** The musical bar count a Bar-Locked Loop locks to: music().barCount
   *  while beat 1 is credible (downbeatLocked), else NaN (no live grid). */
  function loopGridBars(music) {
    if (!music || music.live === false || music.downbeatLocked !== true) return Number.NaN;
    if (music.barCount === null || music.barCount === undefined) return Number.NaN;
    const count = Number(music.barCount);
    return Number.isFinite(count) ? count : Number.NaN;
  }
  /** Bar-Locked Loops: deck A jumps back to where its clip began once it
   *  has played `activeLoop` bars (never past its safe end, never on a
   *  short clip, never again while a jump is still settling). With a live
   *  musical bar grid the jump lands on the music's N-th bar boundary since
   *  the pass began (phase-locked to the downbeats); without one, after N
   *  bars' worth of time at the tempo. */
  function stepLoop(now, music) {
    if (activeLoop === 'off' || !visible || reducedNow || !decks?.activeReady || decks.paused) {
      loopBarMark = Number.NaN; // a pass counted again from where play resumes
      return;
    }
    if (decks.activeSeeking) return;
    const duration = Number(decks.activeDuration);
    if (!(Number.isFinite(duration) && duration >= CLIP_LOOP_MIN_CLIP_S)) return;
    const anchor = Number(decks.anchorTime);
    if (!(Number.isFinite(anchor) && anchor >= 0)) return;
    const safeEnd = duration - CLIP_LOOP_END_MARGIN_S;
    const loopEnd = Math.min(anchor + activeLoop * clipLoopBarSeconds(music), safeEnd);
    if (loopEnd - anchor < CLIP_LOOP_MIN_S) return;
    const current = Number(decks.activeTime);
    if (!Number.isFinite(current)) return;
    const barNow = loopGridBars(music);
    const locked = Number.isFinite(barNow);
    if (!locked) loopBarMark = Number.NaN;
    else if (!Number.isFinite(loopBarMark) || barNow < loopBarMark) loopBarMark = barNow;
    if (loopPendingSettle) {
      if (current < loopEnd) loopPendingSettle = false;
      else return;
    }
    if (now < loopSeekAt) loopSeekAt = -Infinity;
    const due = locked ? (barNow - loopBarMark >= activeLoop || current >= safeEnd) : current >= loopEnd;
    if (!due || now - loopSeekAt < CLIP_LOOP_SEEK_COOLDOWN_MS) return;
    if (decks.seekActive(anchor)) {
      loopSeekAt = now;
      stats.loopSeeks += 1;
      if (locked) {
        loopBarMark = barNow; // the next pass counts from this downbeat
        stats.barLockedSeeks += 1;
      }
      // Wait for an async (or unseekable) stream's currentTime to actually
      // drop below loopEnd before asking for another jump.
      if (decks.activeSeeking || !(Number(decks.activeTime) < loopEnd)) loopPendingSettle = true;
    }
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
    // sub-bass zoom the scenes get. The mood and rhythm (vigorNow) widen the
    // drift a little or calm it; the punch is only ever calmed by them (the
    // limiter's zoom is its most).
    const ken = clipKenBurns(time, moving, vigorNow);
    const punch = clipPunch(state?.zoom, vigorNow);
    // A build-up (the Conductor) leans in a little and firms the blend up.
    const tension = moving && !reducedNow ? Math.min(1, Math.max(0, Number(conductor?.clipTension) || 0)) : 0;
    const pan = moving ? [Math.sin(time * 0.031), Math.cos(time * 0.023)] : [0, 0];
    const bar = Number.isFinite(lastBars) ? lastBars : time / FALLBACK_BAR_S;
    return drawer.draw(target, {
      width: dims.width,
      height: dims.height,
      time,
      dt: moving ? Number(state?.dt) || 0 : 0,
      style: CLIP_STYLES[activeStyle]?.index ?? 1,
      fit: CLIP_FITS[activeFit]?.index ?? 0,
      zoom: ken * punch * (1 + 0.06 * tension),
      pan,
      audio: state?.audio,
      beat: state?.beat,
      trip: (bar * 0.0625 + time * 0.01) % 1,
      luma: decks.activeLuma,
      blend: over && tension > 0 ? { ...over, amount: Math.min(1, over.amount * (1 + 0.15 * tension)) } : over,
      mask: over ? CLIP_MASKS[activeMask]?.index ?? 0 : 0,
    });
  }

  /** The HUD's Next follows the picture sequence of the selected mode. */
  function next() {
    if (destroyed || mode === 'scenes' || mode === 'blend' || (mode === 'mix' && !visible)) return false;
    if (mode === 'mix') {
      wantCut = false;
      askCut({ automatic: false });
      turn(true);
      return true;
    }
    return nextClip() !== false;
  }
  /** A new clip in any mode but Scenes. `request`: { automatic, staticScale }
   *  (the Conductor's drop: automatic, with the static it allows); none: by
   *  hand. True when a clip change is on its way, false when there is none
   *  to change to. */
  function nextClip(request = null) {
    if (destroyed || mode === 'scenes' || !canPlay()) return false;
    if (rendererFailed && glOf()) rendererFailed = false;
    if (rendererFailed) return false;
    clearBackoff();
    manualLoad = null;
    ensureDecks();
    units = 0;
    let asked = true;
    askCut({ automatic: request?.automatic === true, staticScale: request?.staticScale ?? null });
    if (decks.stagedReady) {
      cancelPicture();
      cut({ forceNext: true });
    } else {
      if (decks.loading) decks.dropStaged();
      const list = pool === 'saved' ? savedPlayable() : [];
      if (!(list.length === 1 && list[0].id === decks.activeClip?.id)) {
        wantCut = true;
        pump();
      } else {
        asked = false;
        cutRequest = null;
      }
    }
    wake();
    render();
    return asked;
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
    cutRequest = null;
    manualLoad = null;
    // A renderer that failed is tried again on a fresh choice (while the
    // graphics context is there).
    if (rendererFailed && glOf()) rendererFailed = false;
    if (mode === 'scenes') {
      visible = false;
      cancelRefill();
      renderer?.clearStatic?.();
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
  function setMask(id) {
    if (!VISUALIZER_CLIP_MASK_CHOICES.includes(id) || id === mask) return;
    mask = id;
    activeMask = id === VISUALIZER_CLIP_SHUFFLE ? roll(MASKS_ON, activeMask) : id;
    saveSettings({ visualizerClipMask: mask });
    render();
    redraw();
  }
  function setTransition(id) {
    if (!VISUALIZER_CLIP_TRANSITION_CHOICES.includes(id) || id === transition) return;
    transition = id;
    activeTransition = id === VISUALIZER_CLIP_SHUFFLE ? roll(VISUALIZER_CLIP_TRANSITIONS, activeTransition) : id;
    saveSettings({ visualizerClipTransition: transition });
    render();
  }
  /** Bar loop: 'off', 1, 2, 4 (or their digits) or 'shuffle'. A loop
   *  turned on mid-clip starts from where the clip is now. */
  function setLoop(value) {
    const id = normalizeVisualizerClipLoop(value);
    if (!VISUALIZER_CLIP_LOOP_CHOICES.includes(id) || id === loop) return;
    if (id === 'off' && value !== 'off') return;
    const wasOff = activeLoop === 'off';
    loop = id;
    activeLoop = id === VISUALIZER_CLIP_SHUFFLE ? roll(LOOPS_ON, activeLoop) : id;
    if (wasOff && activeLoop !== 'off') decks?.markAnchor?.();
    loopSeekAt = -Infinity;
    loopPendingSettle = false;
    loopBarMark = Number.NaN;
    saveSettings({ visualizerClipLoop: loop });
    render();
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
    const canResetFolder = !syncingSettings && folderSummary?.counts.has(folder);
    const hadLocalSearch = hasFolders() && (results.length || searching);
    sources = next;
    if (!sources.includes('folder')) forgetFolder('folder');
    const scans = sources.filter((source) => libraries[source]).map((source) => readFolder(source));
    updateFolders();
    clearBackoff();
    cancelRefill();
    searchAbort?.abort();
    searchAbort = null;
    searching = false;
    results = [];
    searchNote = '';
    // A clip from a source no longer searched goes, so the new choice shows
    // at once (My Clips plays its own list whatever is searched: it stays).
    discardSearchPlayback((clip) => !sources.includes(clip.source));
    resetSearchQueue();
    const resetFolder = canResetFolder && resetUnavailableFolder();
    saveSettings({ visualizerClipSources: sources.slice(), visualizerClipSource: legacySource() });
    if (mode !== 'scenes' && canPlay()) {
      ensureDecks();
      pump();
    }
    void Promise.allSettled(scans).then(() => {
      if (destroyed || sources !== next) return;
      if (resetFolder || (canResetFolder && resetUnavailableFolder()) || (hadLocalSearch && !searching)) {
        void search(query, { refresh: false }).then(pump);
      }
    });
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
  function setFolder(id) {
    if (destroyed || !hasFolders() || id === folder) return;
    if (id !== '' && !folderSummary?.counts.has(id)) return;
    folder = id;
    saveSettings({ visualizerClipFolder: folder });
    results = [];
    clearBackoff();
    discardOutsideFolder();
    return search(panel.input.value, { refresh: false }).then(() => {
      if (folder === id && !searching) pump();
    });
  }
  function discardOutsideFolder() {
    if (folder) discardSearchPlayback((clip) => libraries[clip.source] && clip.rawItem?.folder?.toLowerCase() !== folder);
  }
  function discardSearchPlayback(reject, keepSaved = true) {
    if (!decks) return;
    const kept = keepSaved && pool === 'saved' ? savedPlayable() : [];
    const outside = (clip) => clip && !kept.some((item) => item.id === clip.id) && reject(clip);
    const dropActive = outside(decks.activeClip);
    const dropStaged = outside(decks.stagedClip);
    if (!dropActive && !dropStaged) return;
    cancelPicture();
    wantCut = false;
    cutRequest = null;
    if (dropStaged) {
      manualLoad = null;
      decks.dropStaged();
    }
    if (dropActive) {
      visible = false;
      decks.dropActive();
    }
  }
  /** Searches `words` in the chosen source; the answers are listed and
   *  become Free-Flow's clips. */
  function search(words, { refresh = true } = {}) {
    if (destroyed) return Promise.resolve([]);
    if (refresh) {
      for (const source of sources) if (libraries[source]) forgetFolder(source, true);
    }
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
    cutRequest = null;
    if (!visible) decks.pause();
    decks.dropStaged();
    if (decks.activeClip?.id === clip.id) {
      decks.markAnchor?.();
      loopSeekAt = -Infinity;
      loopPendingSettle = false;
      loopBarMark = Number.NaN;
      if (visible) {
        if (clock() - lastTickAt <= CLIP_IDLE_PAUSE_MS) decks.resume();
        redraw();
        render();
      } else {
        show(true);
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
      if (decks.activeClip?.id === clip.id) show(true);
      else {
        askCut({ automatic: false });
        cut({ forceNext: true });
      }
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
    if (saved.some((item) => item.id === clip.id)) updateSaved(saved.filter((item) => item.id !== clip.id));
    else if (saved.length < VISUALIZER_CLIP_SAVED_MAX) updateSaved(normalizeVisualizerClipSaved([...saved, compactClip(clip)]));
    saveSaved();
    if (pool === 'saved') pump();
    render();
  }
  function updateSaved(next) {
    const previouslyPlayable = pool === 'saved' && savedPlayable().length > 0;
    saved = next;
    savedAt = -1;
    const staged = decks?.stagedClip;
    if (pool !== 'saved' || !staged || manualLoad) return;
    const playable = savedPlayable();
    if (playable.some((clip) => clip.id === staged.id) || (!previouslyPlayable && !playable.length)) return;
    cancelPicture();
    decks.dropStaged();
  }
  function add(index) { toggleSaved(results[index]); }
  function remove(index) {
    if (!saved[index]) return;
    updateSaved(saved.filter((_, at) => at !== index));
    saveSaved();
    if (pool === 'saved') pump();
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
    askCut({ automatic: false });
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
      setMask(normalizeVisualizerClipMask(settings.visualizerClipMask));
      setTransition(normalizeVisualizerClipTransition(settings.visualizerClipTransition));
      setLoop(normalizeVisualizerClipLoop(settings.visualizerClipLoop));
      setPool(VISUALIZER_CLIP_POOLS.includes(settings.visualizerClipPool) ? settings.visualizerClipPool : 'search');
      setBars(VISUALIZER_CLIP_BARS.includes(Number(settings.visualizerClipBars)) ? Number(settings.visualizerClipBars) : 16);
      const nextSaved = normalizeVisualizerClipSaved(settings.visualizerClipSaved);
      if (JSON.stringify(nextSaved.map((clip) => clip.id)) !== JSON.stringify(saved.map((clip) => clip.id))) {
        updateSaved(nextSaved);
      }
      hidden = normalizeVisualizerClipHidden(settings.visualizerClipHidden);
      results = results.filter((clip) => !isHidden(clip.id));
      queue = queue.filter((clip) => !isHidden(clip.id));
      const nextQuery = typeof settings.visualizerClipQuery === 'string' ? settings.visualizerClipQuery.trim().slice(0, 120) : '';
      const nextFolder = normalizeVisualizerClipFolder(settings.visualizerClipFolder).toLowerCase();
      const folderChanged = nextFolder !== folder;
      if (nextQuery !== query || folderChanged) {
        if (folderChanged) {
          folder = nextFolder;
          if (hasFolders()) discardOutsideFolder();
          clearBackoff();
        }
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
      } else if (folderChanged && hasFolders()) pump();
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
      folder,
      folderSummary,
      builtinCount: libraries.builtin.summary?.total,
      personalCount: libraries.folder.summary?.total,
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
      mask,
      transition,
      loop,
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
    mask: setMask,
    transition: setTransition,
    loop: setLoop,
    toggleSource,
    setFolder,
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
  // Count already installed packs without fetching the GitHub catalog.
  void readFolder('builtin').catch(() => {});
  if (sources.includes('folder')) void readFolder('folder').catch(() => {});

  return {
    panel,
    packsDrawer,
    stats,
    tick,
    draw,
    shouldDrawClip,
    shouldBlendClip,
    blendSceneTarget,
    drawBlend,
    next,
    /** A new clip in any mode but Scenes (the panel's Next; the Conductor's drop). */
    nextClip,
    /** Hold (vj-controls.js): an automatic cut still waiting goes. */
    cancelAutomatic,
    setMode,
    setStyle,
    setFit,
    setBlend,
    setBlendAmount,
    setPool,
    setBars,
    setMask,
    setTransition,
    setLoop,
    /** The Conductor (conductor.js) this controller follows, or null. */
    setConductor(next) { conductor = next && typeof next === 'object' ? next : null; },
    setSource,
    setSources,
    toggleSource,
    setFolder,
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
    get mask() { return mask; },
    get transition() { return transition; },
    get loop() { return loop; },
    get activeMask() { return activeMask; },
    get activeTransition() { return activeTransition; },
    get activeLoop() { return activeLoop; },
    /** The next clip change is a burst of tuning static (the Conductor
     *  weighs it into a drop). */
    get transitionIsStatic() { return !reducedNow && activeTransition === 'static'; },
    get blendAmount() { return blendAmount; },
    get pool() { return pool; },
    get bars() { return bars; },
    get sources() { return sources.slice(); },
    get folder() { return folder; },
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
      packsDrawer.destroy();
      forgetFolder('folder');
      forgetFolder('builtin');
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
