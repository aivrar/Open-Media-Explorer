/**
 * 3D Overlays: the controller (index.js makes one with the panel's makers).
 * It owns the overlay's own canvas (made the first time the overlays are on,
 * hidden and emptied while they are off), the renderer (model3d-renderer.js),
 * the search and loading (model3d-search.js) and the panel section
 * (model3d-panel.js).
 *
 *   Off (the default)  nothing is made, searched or drawn.
 *   On                 with Built-in among the "Search in" sources a
 *                      built-in form shows at once, else the first model the
 *                      chosen sources give; Free-Flow then takes models from
 *                      the last search (all chosen sources), a new one every
 *                      N bars or on Next; My 3D Models plays only the models
 *                      added. A download that fails falls back to a built-in
 *                      form (Built-in chosen) or the next model found.
 *
 * Look, Dance, Morph, Placement, Layer blend, Rig motion and Rig energy may
 * each be Shuffle: a new one (never the same twice in a row) is rolled
 * whenever a model becomes the one shown. Scale, Placement and Layer blend
 * keep the model out of the show's way (Lower stage and Screen by default);
 * the blend is the canvas's CSS mix-blend-mode, and `blendMode` tells the
 * PNG snapshot (vj-controls.js) to composite it the same way.
 */

import {
  VISUALIZER_3D_BARS, VISUALIZER_3D_BLENDS, VISUALIZER_3D_DANCES, VISUALIZER_3D_MORPHS, VISUALIZER_3D_PLACEMENTS, VISUALIZER_3D_POOLS,
  VISUALIZER_3D_RIG_ENERGIES, VISUALIZER_3D_RIG_MODES, VISUALIZER_3D_SAVED_MAX,
  VISUALIZER_3D_SHUFFLE, VISUALIZER_3D_SOURCES, VISUALIZER_3D_STYLES, normalizeVisualizer3dHidden, normalizeVisualizer3dOpacity,
  normalizeVisualizer3dSaved, normalizeVisualizer3dScale, normalizeVisualizer3dSources, normalizeVisualizerExtras,
} from '../lib/visualizer-settings.js';
import { BUILTIN_3D_MODELS } from './model3d-builtin.js';
import { MODEL3D_BASE_SCALE, createModel3dRenderer } from './model3d-renderer.js';
import {
  formatModel3dFolder, isBundledModel3d, isDownloadedPackModel3d, loadLocalModel3dFile, loadModel3dMesh, MODEL3D_CACHE_MAX, MODEL3D_PACK_MAX_MODELS,
  model3dFolderOf, searchModels3d,
} from './model3d-search.js';
import {
  MODEL3D_TEXT, buildModel3dPanel, model3dSummary, showModel3dPanel, wireModel3dPanel,
} from './model3d-panel.js';
import { createModel3dPacksDrawer } from './model3d-packs-panel.js';

/** How long a failed search waits before Free-Flow asks again (ms). */
export const MODEL3D_SEARCH_RETRY_MS = 30000;
/** How often the playing cover is looked up for Live Album Art 3D (ms). */
export const MODEL3D_ART_CHECK_MS = 1000;
/** The overlay canvas's longest side (pixels): a big window draws it smaller. */
export const MODEL3D_MAX_SIDE = 1920;
/** Most fallback downloads tried after a model fails to load (stops a loop
 *  when every queued model of the chosen sources fails). */
export const MODEL3D_FALLBACK_MAX = 3;
/** A loaded model waiting on a full flash budget gives up after this long (ms). */
export const MODEL3D_SWAP_WAIT_MS = 4000;
/** Seconds a bar is taken to last when the music gives no bar clock. */
const FALLBACK_BAR_S = 2;

/** The Folders pill for My 3D Folder's own top-level files (shown beside
 *  its subfolders). */
export const MODEL3D_ROOT_FOLDER = '__root__';

/** Which sources in `list` currently have folder-grouped models (My 3D Folder
 *  subfolders and/or downloaded Built-in packs). */
function folderGroupedSources(list) {
  let userPack = false;
  let builtin = false;
  for (const card of Array.isArray(list) ? list : []) {
    const folder = model3dFolderOf(card);
    if (!folder) continue;
    if (card.source === 'user-pack') userPack = true;
    else if (isDownloadedPackModel3d(card)) builtin = true;
  }
  return { userPack, builtin };
}

/** Whether `card` belongs to `chosen` folder ('' for All) among the
 *  folder-grouped sources in `grouped`. Sources without folders stay as is. */
function cardInFolder(card, chosen, grouped) {
  if (!chosen) return true;
  const participates = (grouped.userPack && card?.source === 'user-pack')
    || (grouped.builtin && card?.source === 'builtin');
  if (!participates) return true;
  const folder = model3dFolderOf(card);
  return chosen === MODEL3D_ROOT_FOLDER ? folder === '' : folder === chosen;
}

/** Folder pills for `list` (My 3D Folder subfolders and/or downloaded Built-in
 *  packs): [{ id, label, count }] by label, then non-folder models of those
 *  grouped sources when there are both; none while no folders exist. */
export function model3dFolders(list) {
  const grouped = folderGroupedSources(list);
  if (!grouped.userPack && !grouped.builtin) return [];
  const counts = new Map();
  let topUser = 0;
  let topBuiltin = 0;
  for (const card of Array.isArray(list) ? list : []) {
    const isUser = grouped.userPack && card?.source === 'user-pack';
    const isBuiltin = grouped.builtin && card?.source === 'builtin';
    if (!isUser && !isBuiltin) continue;
    const folder = model3dFolderOf(card);
    if (folder) counts.set(folder, (counts.get(folder) || 0) + 1);
    else if (isUser) topUser += 1;
    else topBuiltin += 1;
  }
  if (!counts.size) return [];
  const folders = [...counts].map(([id, count]) => ({ id, label: formatModel3dFolder(id) || id, count }));
  const order = (folder) => folder.label.toLowerCase();
  folders.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  const top = topUser + topBuiltin;
  if (top) {
    const label = topUser === 0 ? MODEL3D_TEXT.folderBuiltinRoot : MODEL3D_TEXT.folderRoot;
    folders.push({ id: MODEL3D_ROOT_FOLDER, label, count: top });
  }
  return folders;
}

/** Active rig modes rolled by Rig motion Shuffle (keeps dancers moving, never Static). */
const RIG_MODE_SHUFFLE_POOL = Object.freeze(VISUALIZER_3D_RIG_MODES.filter((id) => id !== 'static'));

function shuffled(list, random) {
  const out = list.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/** The CSS mix-blend-mode of each Layer blend (Additive Glow: plus-lighter
 *  where the page has it, else lighten). */
export function model3dCssBlend(id) {
  if (id === 'screen') return 'screen';
  if (id === 'lighten') {
    try {
      return globalThis.CSS?.supports?.('mix-blend-mode', 'plus-lighter') ? 'plus-lighter' : 'lighten';
    } catch (_) {
      return 'lighten';
    }
  }
  return 'normal';
}

/** The fields My 3D Models keeps of a card. */
function compactModel(card) {
  const source = card.source === 'pack' ? 'builtin' : card.source;
  const model = {
    id: card.id, source, title: card.title, url: card.url || '', format: card.format || 'glb', identifier: card.identifier || card.file || '',
  };
  if (card.animated === true) model.animated = true;
  return model;
}

/**
 * @param {object} options
 * @param {Function} options.el, options.selectField, options.checkField  the panel's makers
 * @param {{ body }} options.section  section('3D Overlays', 'model3d')
 * @param {Element} [options.stage]  where the overlay canvas goes
 * @param {Element} [options.anchor]  the canvas is placed just after this one
 * @param {Function} options.listen  adds a listener removed on destroy
 * @param {() => { width, height } | null} [options.size]  the drawing size
 * @param {() => string} [options.getArtworkUrl]  the playing cover
 * @param {(url) => Promise<string>} [options.resolveArtworkUrl]  that cover as an
 *        address the canvas may read (same origin); none: used as it is
 * @param {() => boolean} [options.canPlay]  false until the notice is accepted
 *        (and while the tab is hidden or lost): no canvas, context or request
 * @param {(nowSec) => boolean} [options.flashRoom]  the page's flash budget has
 *        room: asked again when a model that took a while to load is about to
 *        take the place of the one shown (none: it waits, swapped on a frame with room)
 * @param {object} [options.deps]  searchModels3d, loadModel3dMesh,
 *        loadLocalModel3dFile, createModel3dRenderer, packsDeps (the 3D
 *        Model Packs drawer's request and timers: model3d-packs-panel.js) (tests)
 */
export function createModel3dController({
  el,
  selectField,
  checkField,
  section,
  stage = null,
  anchor = null,
  listen,
  summarize = () => {},
  extras = {},
  saveSettings = () => {},
  size = () => null,
  getArtworkUrl = () => '',
  resolveArtworkUrl = null,
  random = Math.random,
  clock = () => globalThis.performance?.now?.() ?? Date.now(),
  wake = () => {},
  canPlay = () => true,
  flashRoom = null,
  deps = {},
} = {}) {
  const searchFn = deps.searchModels3d || searchModels3d;
  const loadFn = deps.loadModel3dMesh || loadModel3dMesh;
  const loadLocal = deps.loadLocalModel3dFile || loadLocalModel3dFile;
  const makeRenderer = deps.createModel3dRenderer || createModel3dRenderer;
  const start = normalizeVisualizerExtras({ ...extras, visualizerFolded: [] });

  let on = start.visualizer3dOn;
  let starting = on;
  let sources = start.visualizer3dSources;
  let style = start.visualizer3dStyle;
  let dance = start.visualizer3dDance;
  let morph = start.visualizer3dMorph;
  let pool = start.visualizer3dPool;
  let bars = start.visualizer3dBars;
  let opacityPct = start.visualizer3dOpacity;
  let query = start.visualizer3dQuery;
  let saved = start.visualizer3dSaved;
  let hidden = start.visualizer3dHidden;
  let scalePct = start.visualizer3dScale;

  /** One of `list` other than `previous` (Shuffle never repeats at once). */
  const roll = (list, previous) => {
    const options = list.filter((id) => id !== previous);
    return options[Math.min(options.length - 1, Math.floor(random() * options.length))] || list[0];
  };
  let activeStyle = style === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_STYLES, '') : style;
  let activeDance = dance === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_DANCES, '') : dance;
  let activeMorph = morph === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_MORPHS, '') : morph;
  // Placement, Layer blend, Rig motion and Rig energy: { list, shuffle, key, value, active }.
  const extra = {
    placement: { list: VISUALIZER_3D_PLACEMENTS, key: 'visualizer3dPlacement' },
    blend: { list: VISUALIZER_3D_BLENDS, key: 'visualizer3dBlend' },
    rigMode: { list: VISUALIZER_3D_RIG_MODES, shuffle: RIG_MODE_SHUFFLE_POOL, key: 'visualizer3dRigMode' },
    rigEnergy: { list: VISUALIZER_3D_RIG_ENERGIES, key: 'visualizer3dRigEnergy' },
  };
  for (const entry of Object.values(extra)) {
    entry.value = start[entry.key];
    entry.active = entry.value === VISUALIZER_3D_SHUFFLE ? roll(entry.shuffle || entry.list, '') : entry.value;
  }
  function rollShuffles() {
    if (style === VISUALIZER_3D_SHUFFLE) activeStyle = roll(VISUALIZER_3D_STYLES, activeStyle);
    if (dance === VISUALIZER_3D_SHUFFLE) activeDance = roll(VISUALIZER_3D_DANCES, activeDance);
    if (morph === VISUALIZER_3D_SHUFFLE) activeMorph = roll(VISUALIZER_3D_MORPHS, activeMorph);
    for (const entry of Object.values(extra)) {
      if (entry.value === VISUALIZER_3D_SHUFFLE) entry.active = roll(entry.shuffle || entry.list, entry.active);
    }
    applyBlend();
  }

  // Every model the last search gave (allResults) and those shown and
  // played: all of them, or only My 3D Folder's userPackFolder ('' for all,
  // MODEL3D_ROOT_FOLDER for its top-level files, else a folder path) with
  // the other sources' models.
  let allResults = [];
  let results = [];
  let queue = [];
  let userPackFolder = '';
  let userPackFolders = [];
  // Built-in and My 3D Folder totals (null until read) and how many My 3D
  // Folder models the last search or refill gave Free-Flow.
  let builtinTotal = null;
  let userPackTotal = null;
  let userPackReady = 0;
  let savedAt = -1;
  let builtinAt = -1;
  let active = null; // the card shown
  let mesh = null; // its mesh
  let loading = null; // the card being loaded
  let loadingAutomatic = false;
  let loadToken = 0;
  let loadAbort = null;
  let note = ''; // 'failed' | 'local': until the next change
  let searching = false;
  let searchNote = '';
  let searchAbort = null;
  let searchToken = 0;
  let refillAbort = null;
  let refillPending = null;
  let refillRetryAt = -Infinity;
  let canvas = null;
  let renderer = null;
  let rendererFailed = false;
  let units = 0;
  let lastBars = Number.NaN;
  let lastClock = Number.NaN;
  let tickTime = Number.NaN;
  let artCheckAt = -Infinity;
  let artAsked = ''; // the cover last handed to the resolver
  let artToken = 0;
  let brightnessPct = 100;
  let shownOpacity = '';
  let canvasCleanups = [];
  let width = 0;
  let height = 0;
  let shownSig = '';
  let destroyed = false;
  // The Conductor (conductor.js, setConductor): a build-up holds the
  // bar-timed model changes for the drop and draws the model a little back.
  let conductor = null;
  const stats = { loads: 0, failed: 0, changes: 0, draws: 0, searches: 0, swapsHeld: 0, swapsTimedOut: 0 };
  // A model loaded while the page's flash budget was full: { token, card, next, failNote, resolve, since, automatic }.
  let heldSwap = null;
  const roomNow = () => {
    if (typeof flashRoom !== 'function') return true;
    try { return flashRoom(clock() / 1000) !== false; } catch (_) { return false; }
  };
  const conductorDefers = () => {
    try { return Boolean(conductor?.deferLayer?.('model3d')); } catch (_) { return false; }
  };

  // Get 3D Packs: asks nothing until opened; a pack installed or removed
  // shows in Built-in at once (packsChanged).
  const packsDrawer = createModel3dPacksDrawer({
    el, listen, deps: deps.packsDeps, onPacksChanged: (change) => packsChanged(change),
  });
  const panel = buildModel3dPanel({
    el, selectField, checkField, section, packsDrawer,
  });

  /* ---- Saving ---- */
  let syncingSettings = false;
  function persist(partial) {
    if (syncingSettings) return;
    syncingSettings = true;
    try { saveSettings(partial); } finally { syncingSettings = false; }
  }
  const saveSaved = () => persist({ visualizer3dSaved: saved.map(compactModel) });
  const saveHidden = () => persist({ visualizer3dHidden: hidden.slice() });

  function redraw() {
    tickTime = Number.NaN;
    wake();
  }

  /* ---- The canvas and renderer, made when first wanted ---- */
  let shownBlend = '';
  function applyBlend() {
    const css = model3dCssBlend(extra.blend.active);
    if (!canvas?.style || css === shownBlend) return;
    shownBlend = css;
    canvas.style.mixBlendMode = css === 'normal' ? '' : css;
  }
  function setBrightness(value) {
    const pct = Number(value);
    brightnessPct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 100;
    const light = brightnessPct / 100;
    const opacity = light >= 1 ? '' : String(light);
    if (canvas?.style && opacity !== shownOpacity) {
      shownOpacity = opacity;
      canvas.style.opacity = opacity;
    }
  }
  function ensureCanvas() {
    if (canvas || destroyed) return canvas;
    canvas = el('canvas', 'viz-model3d', { 'aria-hidden': 'true' });
    canvas.width = 0;
    canvas.height = 0;
    if (stage) {
      if (anchor && anchor.parentNode === stage && typeof stage.insertBefore === 'function') stage.insertBefore(canvas, anchor.nextSibling || null);
      else stage.append(canvas);
    }
    const target = canvas;
    const onLost = (event) => {
      event?.preventDefault?.();
      renderer?.contextLost();
    };
    const onRestored = () => {
      renderer?.restore();
      artCheckAt = -Infinity;
      artAsked = '';
      redraw();
    };
    target.addEventListener('webglcontextlost', onLost);
    target.addEventListener('webglcontextrestored', onRestored);
    canvasCleanups = [
      () => target.removeEventListener('webglcontextlost', onLost),
      () => target.removeEventListener('webglcontextrestored', onRestored),
    ];
    shownOpacity = '';
    setBrightness(brightnessPct);
    shownBlend = '';
    applyBlend();
    return canvas;
  }
  function ensureRenderer() {
    if (renderer || rendererFailed || destroyed || !canvas) return renderer;
    try {
      renderer = makeRenderer({ canvas, onTextureReady: redraw });
      if (mesh) renderer.setMesh(mesh);
      artCheckAt = -Infinity;
      artAsked = '';
    } catch (error) {
      console.error('3D overlay could not be drawn:', error);
      rendererFailed = true;
      renderer = null;
    }
    return renderer;
  }
  /** The renderer and its canvas go (the context with them); turning the
   *  overlays on again makes a fresh canvas and context. */
  function dropRenderer() {
    renderer?.destroy();
    renderer = null;
    artToken += 1;
    artAsked = '';
    shownOpacity = '';
    for (const off of canvasCleanups) off();
    canvasCleanups = [];
    if (canvas) {
      canvas.hidden = true;
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove?.();
      canvas = null;
    }
  }
  /** The playing cover to `drawer`: through the resolver (once per cover)
   *  when there is one, else as it is. */
  function showArtwork(drawer, url) {
    if (!resolveArtworkUrl || !url) {
      artAsked = '';
      drawer.setArtworkUrl(url);
      return;
    }
    if (url === artAsked) return;
    artAsked = url;
    const token = ++artToken;
    Promise.resolve()
      .then(() => resolveArtworkUrl(url))
      .then((readable) => String(readable || ''), () => '')
      .then((readable) => {
        if (token === artToken && !destroyed && renderer === drawer) drawer.setArtworkUrl(readable);
      });
  }

  /* ---- Loading a model ---- */
  const isHidden = (id) => hidden.includes(id);
  const savedPlayable = () => saved.filter((card) => !isHidden(card.id));
  const builtins = () => BUILTIN_3D_MODELS.filter((card) => !isHidden(card.id));
  /** Built-in forms may stand in (first paint, a failed download) only
   *  while Built-in is one of the "Search in" sources. */
  const builtinsChosen = () => sources.includes('builtin') && builtins().length > 0;
  /** A form made from maths (made at once, never downloaded; not a bundled or downloaded pack .glb). */
  const isForm = (card) => card?.source === 'builtin' && !isBundledModel3d(card) && !isDownloadedPackModel3d(card);
  /** True while Free-Flow supplies models (either chosen, or My 3D Models is empty). */
  const useSearchPool = () => pool !== 'saved' || !savedPlayable().length;
  /** `list` (a search's answer) becomes the results: the folders counted
   *  from all of it, the chosen one kept while it is still there. */
  function setResults(list) {
    allResults = list;
    userPackFolders = (sources.includes('user-pack') || sources.includes('builtin')) ? model3dFolders(allResults) : [];
    if (userPackFolder && !userPackFolders.some((folder) => folder.id === userPackFolder)) userPackFolder = '';
    const grouped = folderGroupedSources(allResults);
    results = userPackFolder ? allResults.filter((card) => cardInFolder(card, userPackFolder, grouped)) : allResults;
    countUserPack(results);
  }
  /** The next card of Free-Flow's queue other than `skip` (taken off it). */
  function nextQueued(skip) {
    while (queue.length) {
      const card = queue.shift();
      if (!isHidden(card.id) && card.id !== active?.id && card.id !== skip) return card;
    }
    return null;
  }

  function cancelLoad() {
    loadToken += 1;
    if (heldSwap) {
      const held = heldSwap;
      heldSwap = null;
      held.resolve(false);
    }
    loadAbort?.abort();
    loadAbort = null;
    loading = null;
    loadingAutomatic = false;
  }
  /** Hold or a new song: an automatic load or held swap goes; Next pressed by hand stays. */
  function cancelAutomatic() {
    if (!loadingAutomatic) return;
    cancelLoad();
    render();
  }

  /** Shows `card` once its mesh is ready (the one shown stays until then).
   *  Resolves true when it is shown. */
  function loadCard(card, { retries = MODEL3D_FALLBACK_MAX, failNote = '', automatic = false } = {}) {
    if (!card || destroyed) return Promise.resolve(false);
    cancelLoad();
    const token = loadToken;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    loadAbort = controller;
    loading = card;
    loadingAutomatic = Boolean(automatic);
    note = '';
    render();
    return Promise.resolve()
      .then(() => loadFn(card, { signal: controller?.signal }))
      .then((next) => {
        if (token !== loadToken || destroyed) return false;
        // Asked again now it is ready (a download can take seconds): with
        // the page's flash budget full, the model shown stays until a frame
        // with room (tick), never an unbudgeted swap.
        if (active && !roomNow()) {
          stats.swapsHeld += 1;
          return new Promise((resolve) => {
            heldSwap = {
              token, card, next, failNote, resolve, since: clock(), automatic: Boolean(automatic),
            };
            wake();
          });
        }
        return present(card, next, failNote);
      }, (error) => {
        if (token !== loadToken || destroyed) return false;
        loading = null;
        loadingAutomatic = false;
        loadAbort = null;
        if (error?.name === 'AbortError') {
          render();
          return false;
        }
        stats.failed += 1;
        const reason = failNote || (card.source === 'local' ? 'local' : 'failed');
        // A download that fails: a built-in form shows instead (Built-in
        // chosen), else up to MODEL3D_FALLBACK_MAX queued models of the chosen sources.
        if (!isForm(card) && retries > 0 && on) {
          let fallback = null;
          if (builtinsChosen()) fallback = nextBuiltin();
          else if (useSearchPool()) fallback = nextQueued(card.id);
          if (fallback) {
            return loadCard(fallback, { retries: retries - 1, failNote: reason, automatic }).then(() => false);
          }
        }
        note = reason;
        render();
        return false;
      });
  }
  /** `card` (its mesh `next`) takes the place of the model shown. */
  function present(card, next, failNote) {
    loading = null;
    loadingAutomatic = false;
    loadAbort = null;
    active = card;
    mesh = next;
    note = failNote;
    renderer?.setMesh(next);
    artCheckAt = -Infinity;
    units = 0;
    stats.loads += 1;
    stats.changes += 1;
    rollShuffles();
    redraw();
    render();
    return true;
  }
  function nextBuiltin() {
    const list = builtins();
    if (!list.length) return null;
    for (let tries = 0; tries < list.length; tries += 1) {
      builtinAt = (builtinAt + 1) % list.length;
      if (list[builtinAt].id !== active?.id || list.length === 1) return list[builtinAt];
    }
    return list[0];
  }
  function showBuiltin(options) {
    const card = nextBuiltin();
    return card ? loadCard(card, options) : Promise.resolve(false);
  }

  /** The next model: My 3D Models in turn, else Free-Flow's queue (asking
   *  the search for more when it is empty). */
  function nextModel(options = {}) {
    if (destroyed || !on) return Promise.resolve(false);
    const automatic = options?.automatic === true;
    units = 0;
    refillRetryAt = -Infinity;
    const list = pool === 'saved' ? savedPlayable() : [];
    if (list.length) {
      for (let tries = 0; tries < list.length; tries += 1) {
        savedAt = (savedAt + 1) % list.length;
        if (list[savedAt].id !== active?.id || list.length === 1) return loadCard(list[savedAt], { automatic });
      }
    }
    const queued = nextQueued('');
    if (queued) return loadCard(queued, { automatic });
    const pending = refill();
    if (builtinsChosen()) return showBuiltin({ automatic });
    // Built-in not chosen: wait for the search and show what it found.
    const token = loadToken;
    return pending?.then(() => (token === loadToken && on && !destroyed && canPlay() && queue.length ? nextModel({ automatic }) : false)) ?? Promise.resolve(false);
  }

  /** With Built-in or My 3D Folder chosen every one of its models is asked
   *  for (each outside site is still asked for few: model3d-search.js). */
  function searchOptions(signal, onUserPackTotal, onBuiltinTotal) {
    return {
      sources: sources.slice(),
      query,
      hidden: hidden.slice(),
      limit: sources.includes('user-pack') || sources.includes('builtin') ? MODEL3D_PACK_MAX_MODELS : 24,
      signal,
      onUserPackTotal,
      onBuiltinTotal,
    };
  }
  /** Whether `controller` is still the search or refill running. */
  const isCurrent = (controller) => controller === searchAbort || controller === refillAbort;
  /** The search options for `controller`, keeping live counts while current. */
  function countedOptions(controller) {
    let userReported = false;
    let builtinReported = false;
    return {
      options: searchOptions(
        controller.signal,
        (count) => {
          if (isCurrent(controller) && !destroyed && Number.isInteger(count) && count >= 0) {
            userReported = true;
            userPackTotal = count;
          }
        },
        (count) => {
          if (isCurrent(controller) && !destroyed && Number.isInteger(count) && count >= 0) {
            builtinReported = true;
            builtinTotal = count;
          }
        },
      ),
      userReported: () => userReported,
      builtinReported: () => builtinReported,
    };
  }
  /** Notes how many My 3D Folder models `list` (a search's answer) gives Free-Flow. */
  function countUserPack(list) {
    userPackReady = list.reduce((count, card) => count + (card?.source === 'user-pack' ? 1 : 0), 0);
  }
  /** Free-Flow asks the search for more while the current model remains usable. */
  function refill() {
    if (destroyed || !on || !canPlay() || !useSearchPool()) return;
    if (refillPending) return refillPending;
    if (searchAbort || clock() < refillRetryAt) return;
    const controller = typeof AbortController === 'function' ? new AbortController() : { signal: undefined, abort() {} };
    refillAbort = controller;
    stats.searches += 1;
    const counted = countedOptions(controller);
    refillPending = Promise.resolve()
      .then(() => (refillAbort === controller && !destroyed ? searchFn({ ...counted.options, deps: deps.searchDeps }) : []))
      .then((list) => {
        if (refillAbort !== controller || destroyed) return false;
        if (sources.includes('user-pack') && !counted.userReported()) userPackTotal = null;
        if (sources.includes('builtin') && !counted.builtinReported()) builtinTotal = null;
        let found = (Array.isArray(list) ? list : []).filter((card) => !isHidden(card.id));
        // Nothing listed yet (on with the saved sources, or only local files),
        // or the chosen folder vanished on disk: refresh the list and folders.
        const localCards = allResults.filter((card) => card.source === 'local');
        const groupedFound = folderGroupedSources(found);
        const folderGone = Boolean(userPackFolder && (sources.includes('user-pack') || sources.includes('builtin'))
          && (groupedFound.userPack || groupedFound.builtin)
          && !model3dFolders(found).some((folder) => folder.id === userPackFolder));
        if (!allResults.some((card) => card.source !== 'local') || folderGone) setResults([...localCards, ...found]);
        found = userPackFolder ? found.filter((card) => cardInFolder(card, userPackFolder, groupedFound)) : found;
        countUserPack(found);
        const fresh = found.filter((card) => card.id !== active?.id);
        queue = shuffled(fresh, random);
        if (!fresh.length) refillRetryAt = clock() + MODEL3D_SEARCH_RETRY_MS;
      }, () => {
        if (refillAbort !== controller || destroyed) return;
        refillRetryAt = clock() + MODEL3D_SEARCH_RETRY_MS;
      })
      .finally(() => {
        if (refillAbort !== controller) return;
        refillAbort = null;
        refillPending = null;
        render();
      });
    return refillPending;
  }
  function cancelSearches() {
    searchToken += 1;
    refillAbort?.abort();
    refillAbort = null;
    refillPending = null;
    searchAbort?.abort();
    searchAbort = null;
    searching = false;
  }

  function resize() {
    if (!on || destroyed) return false;
    const dims = size() || {};
    const w = Math.max(0, Math.floor(Number(dims.width) || 0));
    const h = Math.max(0, Math.floor(Number(dims.height) || 0));
    const scale = Math.min(1, MODEL3D_MAX_SIDE / Math.max(w, h));
    const nextWidth = w ? Math.max(1, Math.round(w * scale)) : 0;
    const nextHeight = h ? Math.max(1, Math.round(h * scale)) : 0;
    if (width === nextWidth && height === nextHeight) return false;
    width = nextWidth;
    height = nextHeight;
    tickTime = Number.NaN;
    return true;
  }
  function refreshArtwork() {
    if (!on || !mesh?.usesArtwork || destroyed) return;
    artCheckAt = -Infinity;
    redraw();
  }

  /* ---- The tab's frames ---- */
  /** One frame of the tab (index.js drawFrame): the bar count, the model
   *  changes, the cover, and the 3D picture itself. `hold` (vj-controls.js
   *  Hold): the model moves on with the music, no change by the bar. */
  function tick(state, {
    bars: barCount = Number.NaN, music = null, brightness: frameBrightness, reducedMotion = false, hold = false,
  } = {}) {
    // Before the notice is accepted: no canvas, no context, no request.
    if (destroyed || !on || !state || rendererFailed || !canPlay()) return;
    if (heldSwap) {
      const held = heldSwap;
      const nowSwap = clock();
      if (nowSwap < held.since) held.since = nowSwap;
      if (held.token !== loadToken || (hold && held.automatic)) {
        heldSwap = null;
        if (held.token === loadToken) { loading = null; loadingAutomatic = false; loadAbort = null; render(); }
        held.resolve(false);
      } else if (roomNow()) {
        heldSwap = null;
        held.resolve(present(held.card, held.next, held.failNote));
      } else if (nowSwap - held.since >= MODEL3D_SWAP_WAIT_MS) {
        heldSwap = null;
        loading = null;
        loadingAutomatic = false;
        loadAbort = null;
        stats.swapsTimedOut += 1;
        render();
        held.resolve(false);
      }
    }
    resize();
    if (state.time === tickTime) return;
    tickTime = state.time;
    ensureCanvas();
    if (canvas.hidden) canvas.hidden = false;
    if (starting) startPlayback();
    const moving = !state.still && !reducedMotion;
    const now = clock();
    if (moving) {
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
      if (!hold && units >= bars && !loading && !conductorDefers()) nextModel({ automatic: true });
    } else {
      lastBars = lastClock = Number.NaN;
    }
    const drawer = mesh ? ensureRenderer() : null;
    if (drawer) {
      if (mesh.usesArtwork && now - artCheckAt >= MODEL3D_ART_CHECK_MS) {
        artCheckAt = now;
        let url = '';
        try { url = String(getArtworkUrl() || ''); } catch (_) { url = ''; }
        showArtwork(drawer, url);
      }
      drawer.resize(width, height);
      setBrightness(frameBrightness !== undefined ? frameBrightness : brightnessPct);
      const pullback = moving ? Math.min(0.35, Math.max(0, Number(conductor?.model3dPullback) || 0)) : 0;
      const drawn = drawer.draw(state, {
        ...(pullback > 0 ? { size: MODEL3D_BASE_SCALE * (1 - pullback) } : {}),
        style: activeStyle,
        dance: activeDance,
        morph: activeMorph,
        scale: scalePct / 100,
        placement: extra.placement.active,
        rigMode: extra.rigMode.active,
        rigEnergy: extra.rigEnergy.active,
        opacity: opacityPct / 100,
        bars: barCount,
        music: typeof music === 'function' ? music() : music,
        moving,
      });
      if (drawn) stats.draws += 1;
      else if (drawer.failed) {
        rendererFailed = true;
        dropRenderer();
        render();
      }
    }
    const sig = `${active?.id || ''}|${loading?.id || ''}|${statusNow()}`;
    if (sig !== shownSig) render();
  }

  /* ---- Settings from the panel ---- */
  function startPlayback() {
    // Waits for the notice: the first frame after Continue starts it.
    if (!canPlay()) {
      starting = true;
      return;
    }
    starting = false;
    if (!active && !loading) {
      const first = builtinsChosen() ? showBuiltin() : nextModel();
      if (isForm(loading) && pool === 'saved' && savedPlayable().length) {
        const token = loadToken;
        first.then(() => {
          if (on && !destroyed && token === loadToken && pool === 'saved') nextModel();
        });
      }
    }
    if (!queue.length) refill();
  }

  function setOn(value, { start: startNow = true } = {}) {
    const next = value === true;
    if (next === on || destroyed) {
      render();
      return;
    }
    on = next;
    persist({ visualizer3dOn: on });
    units = 0;
    lastBars = lastClock = tickTime = Number.NaN;
    if (on) {
      rendererFailed = false;
      refillRetryAt = -Infinity;
      if (canPlay()) {
        ensureCanvas();
        canvas.hidden = false;
      }
      if (startNow) startPlayback();
      else starting = false;
      redraw();
    } else {
      starting = false;
      cancelLoad();
      cancelSearches();
      dropRenderer();
    }
    render();
  }
  function setChoice(kind, id) {
    if (kind === 'style') {
      if ((id !== VISUALIZER_3D_SHUFFLE && !VISUALIZER_3D_STYLES.includes(id)) || id === style) return;
      style = id;
      activeStyle = id === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_STYLES, activeStyle) : id;
      persist({ visualizer3dStyle: style });
    } else if (kind === 'dance') {
      if ((id !== VISUALIZER_3D_SHUFFLE && !VISUALIZER_3D_DANCES.includes(id)) || id === dance) return;
      dance = id;
      activeDance = id === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_DANCES, activeDance) : id;
      persist({ visualizer3dDance: dance });
    } else if (extra[kind]) {
      const entry = extra[kind];
      if ((id !== VISUALIZER_3D_SHUFFLE && !entry.list.includes(id)) || id === entry.value) return;
      entry.value = id;
      entry.active = id === VISUALIZER_3D_SHUFFLE ? roll(entry.shuffle || entry.list, entry.active) : id;
      if (kind === 'blend') applyBlend();
      persist({ [entry.key]: id });
    } else {
      if ((id !== VISUALIZER_3D_SHUFFLE && !VISUALIZER_3D_MORPHS.includes(id)) || id === morph) return;
      morph = id;
      activeMorph = id === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_MORPHS, activeMorph) : id;
      persist({ visualizer3dMorph: morph });
    }
    redraw();
    render();
  }
  function setPool(id) {
    if (!VISUALIZER_3D_POOLS.includes(id) || id === pool) return;
    pool = id;
    savedAt = -1;
    persist({ visualizer3dPool: pool });
    render();
  }
  function setBars(value) {
    const number = Number(value);
    if (!VISUALIZER_3D_BARS.includes(number) || number === bars) return;
    bars = number;
    persist({ visualizer3dBars: bars });
    render();
  }
  // `save: false`: a slider being dragged (shown live, saved on release).
  function setOpacity(value, { save = true } = {}) {
    const next = normalizeVisualizer3dOpacity(value);
    if (next === opacityPct && !save) return;
    if (save) persist({ visualizer3dOpacity: next });
    if (next === opacityPct) return;
    opacityPct = next;
    redraw();
    render();
  }
  /** Model Scale (percent); `save: false` while the slider is dragged. */
  function setScale(value, { save = true } = {}) {
    const next = normalizeVisualizer3dScale(value);
    if (next === scalePct && !save) return;
    if (save) persist({ visualizer3dScale: next });
    if (next === scalePct) return;
    scalePct = next;
    redraw();
    render();
  }
  /** `refresh` (a source pill clicked): the results are searched again at
   *  once (while on and playable) so the list shows the chosen sources. */
  function setSources(list, { refresh = false } = {}) {
    if (destroyed) return;
    const next = normalizeVisualizer3dSources(list);
    if (next.length === sources.length && next.every((id, index) => id === sources[index])) {
      render();
      return;
    }
    sources = next;
    const loadingSource = loading?.source === 'pack' ? 'builtin' : loading?.source;
    if (loading && loadingSource !== 'local' && !sources.includes(loadingSource)
      && !(pool === 'saved' && savedPlayable().some((card) => card.id === loading.id))) cancelLoad();
    cancelSearches();
    allResults = [];
    results = [];
    queue = [];
    builtinTotal = null;
    userPackTotal = null;
    userPackReady = 0;
    userPackFolders = [];
    if (!sources.includes('user-pack') && !sources.includes('builtin')) userPackFolder = '';
    searchNote = '';
    refillRetryAt = -Infinity;
    persist({ visualizer3dSources: sources.slice() });
    if (refresh && on && canPlay()) {
      const pending = search(query);
      const token = searchToken;
      pending.then(() => {
        if (token === searchToken && on && !destroyed && canPlay() && !active && !loading && useSearchPool() && (results.length || builtinsChosen())) {
          startPlayback();
        }
      });
      return;
    }
    if (on && !active && !loading) startPlayback();
    else refill();
    render();
  }
  /** "Search in": source `id` on or off; the last one on stays on. */
  function toggleSource(id) {
    if (!VISUALIZER_3D_SOURCES.includes(id) || destroyed) return;
    if (sources.includes(id)) {
      if (sources.length === 1) {
        render();
        return;
      }
      setSources(sources.filter((other) => other !== id), { refresh: true });
    } else setSources([...sources, id], { refresh: true });
  }
  /** The Folders pill `id` ('' for All): the list and Free-Flow keep only
   *  that folder's models (no new search). */
  function setUserPackFolder(id) {
    if (destroyed) return;
    if (!sources.includes('user-pack') && !sources.includes('builtin')) {
      userPackFolder = '';
      userPackFolders = [];
      render();
      return;
    }
    const next = typeof id === 'string' && userPackFolders.some((folder) => folder.id === id) ? id : '';
    if (next === userPackFolder) {
      render();
      return;
    }
    userPackFolder = next;
    const grouped = folderGroupedSources(allResults);
    results = next ? allResults.filter((card) => cardInFolder(card, next, grouped)) : allResults;
    countUserPack(results);
    queue = shuffled(results, random);
    refillRetryAt = -Infinity;
    render();
  }
  /** Searches `words` in the chosen sources; the answers are listed and
   *  become Free-Flow's models. */
  function search(words) {
    if (destroyed) return Promise.resolve([]);
    query = String(words || '').trim().slice(0, 120);
    persist({ visualizer3dQuery: query, visualizer3dSources: sources.slice() });
    cancelSearches();
    const controller = typeof AbortController === 'function' ? new AbortController() : { signal: undefined, abort() {} };
    searchAbort = controller;
    searching = true;
    searchNote = '';
    stats.searches += 1;
    render();
    const counted = countedOptions(controller);
    return Promise.resolve()
      .then(() => (searchAbort === controller && !destroyed ? searchFn({ ...counted.options, deps: deps.searchDeps }) : results))
      .then((list) => {
        if (searchAbort !== controller || destroyed) return results;
        if (sources.includes('user-pack') && !counted.userReported()) userPackTotal = null;
        if (sources.includes('builtin') && !counted.builtinReported()) builtinTotal = null;
        setResults((Array.isArray(list) ? list : []).filter((card) => !isHidden(card.id)));
        searchNote = results.length ? '' : 'noResults';
        queue = shuffled(results, random);
        refillRetryAt = results.length ? -Infinity : clock() + MODEL3D_SEARCH_RETRY_MS;
        // Nothing showing yet (Built-in not chosen, Free-Flow active): the first one found.
        if (on && !active && !loading && queue.length && canPlay() && useSearchPool()) nextModel();
        return results;
      }, (error) => {
        if (searchAbort !== controller || destroyed || error?.name === 'AbortError') return results;
        searchNote = 'searchFailed';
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
  /** Downloaded Built-in packs changed on disk: searched again while playing,
   *  else the listing is dropped so the next search or refill reads afresh. */
  function rereadBuiltinPacks() {
    if (destroyed || !sources.includes('builtin')) return;
    if (on && canPlay()) {
      search(query);
      return;
    }
    cancelSearches();
    allResults = [];
    results = [];
    queue = [];
    builtinTotal = null;
    userPackTotal = null;
    userPackReady = 0;
    userPackFolders = [];
    searchNote = '';
    refillRetryAt = -Infinity;
    refill();
    render();
  }
  /** A 3D pack was installed or removed (the Get 3D Packs drawer). An
   *  installed one turns Built-in on when it was off, so the new pack's
   *  models, Built-in (N) count and Folders pill show at once. */
  function packsChanged({ action } = {}) {
    if (destroyed) return;
    if (action === 'installed' && !sources.includes('builtin')) {
      setSources([...sources, 'builtin'], { refresh: true });
      return;
    }
    if (action === 'installed' || action === 'removed') rereadBuiltinPacks();
  }
  /** Shows `card` now (the overlays come on first). */
  function playCard(card) {
    if (!card || destroyed || isHidden(card.id)) return Promise.resolve(false);
    refillRetryAt = -Infinity;
    if (!on) setOn(true, { start: false });
    units = 0;
    wake();
    return loadCard(card);
  }
  function play(index) { return playCard(results[index]); }
  function playSaved(index) {
    if (!saved[index]) return Promise.resolve(false);
    savedAt = savedPlayable().findIndex((card) => card.id === saved[index].id);
    return playCard(saved[index]);
  }
  /** Adds `card` to My 3D Models, or takes it off (local files are never kept). */
  function toggleSaved(card) {
    if (!card || card.source === 'local') return;
    if (saved.some((item) => item.id === card.id)) saved = saved.filter((item) => item.id !== card.id);
    else if (saved.length < VISUALIZER_3D_SAVED_MAX) saved = normalizeVisualizer3dSaved([...saved, compactModel(card)]);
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
  function saveActive() { toggleSaved(active); }
  function clearActive() {
    cancelLoad();
    active = null;
    mesh = null;
    renderer?.setMesh(null);
    renderer?.clear?.();
  }
  /** The model shown never comes back; the next one follows. */
  function hide() {
    const id = active?.id;
    const isLocal = active?.source === 'local';
    if (!id || destroyed || !on) return Promise.resolve(false);
    clearActive();
    if (!isLocal) {
      hidden = normalizeVisualizer3dHidden([...hidden, id]);
      saveHidden();
    }
    if (saved.some((item) => item.id === id)) {
      saved = saved.filter((item) => item.id !== id);
      saveSaved();
    }
    queue = queue.filter((card) => card.id !== id);
    setResults(allResults.filter((card) => card.id !== id));
    render();
    return nextModel();
  }
  function openFile() {
    if (destroyed) return;
    try { panel.fileInput.click?.(); } catch (_) {}
  }
  /** A .glb / .stl from this computer: read, listed first and shown now. */
  function loadFile(file) {
    if (destroyed || !file) return Promise.resolve(false);
    cancelLoad();
    const token = loadToken;
    const controller = new AbortController();
    loadAbort = controller;
    loading = { id: 'local', title: String(file.name || 'Model'), source: 'local' };
    note = '';
    render();
    return Promise.resolve()
      .then(() => loadLocal(file, { signal: controller.signal }))
      .then((card) => {
        if (destroyed || token !== loadToken) return false;
        loadAbort = null;
        loading = null;
        if (isHidden(card.id)) {
          hidden = hidden.filter((id) => id !== card.id);
          saveHidden();
        }
        const others = allResults.filter((item) => item.source !== 'local');
        const recent = allResults.filter((item) => item.source === 'local' && item.id !== card.id).slice(0, MODEL3D_CACHE_MAX - 1);
        setResults([card, ...recent, ...others]);
        return playCard(card);
      }, () => {
        if (destroyed || token !== loadToken) return false;
        loadAbort = null;
        loading = null;
        note = 'local';
        render();
        return false;
      });
  }

  /** Reflect a profile change without writing those settings back. */
  function applySettings(settings) {
    if (destroyed || syncingSettings) return;
    syncingSettings = true;
    try {
      if (!settings.visualizer3dOn && on) setOn(false);
      if (query !== settings.visualizer3dQuery) {
        query = settings.visualizer3dQuery;
        panel.input.value = query;
        cancelSearches();
        allResults = [];
        results = [];
        queue = [];
        builtinTotal = null;
        userPackTotal = null;
        userPackReady = 0;
        userPackFolders = [];
        searchNote = '';
        refillRetryAt = -Infinity;
      }
      if (JSON.stringify(saved) !== JSON.stringify(settings.visualizer3dSaved)) {
        saved = settings.visualizer3dSaved;
        savedAt = -1;
      }
      hidden = settings.visualizer3dHidden;
      if (loading && isHidden(loading.id)) cancelLoad();
      if (active && isHidden(active.id)) clearActive();
      setResults(allResults.filter((card) => !isHidden(card.id)));
      queue = queue.filter((card) => !isHidden(card.id));
      setSources(settings.visualizer3dSources);
      setChoice('style', settings.visualizer3dStyle);
      setChoice('dance', settings.visualizer3dDance);
      setChoice('morph', settings.visualizer3dMorph);
      setPool(settings.visualizer3dPool);
      setBars(settings.visualizer3dBars);
      setOpacity(settings.visualizer3dOpacity);
      setScale(settings.visualizer3dScale);
      for (const kind of Object.keys(extra)) setChoice(kind, settings[extra[kind].key]);
      if (settings.visualizer3dOn && !on) setOn(true);
      if (on && !active && !loading) startPlayback();
      else if (!queue.length) refill();
      render();
    } finally {
      syncingSettings = false;
    }
  }

  /* ---- The panel ---- */
  function statusNow() {
    if (!on) return '';
    if (rendererFailed) return 'noGraphics';
    if (loading) return 'loading';
    return note;
  }
  /** The search's note: My 3D Folder searched alone and empty says where
   *  the files go. */
  function searchNoteText() {
    if (searchNote === 'noResults') {
      return sources.length === 1 && sources[0] === 'user-pack' ? MODEL3D_TEXT.userPackEmpty : MODEL3D_TEXT.noResults;
    }
    return searchNote === 'searchFailed' ? MODEL3D_TEXT.searchFailed : '';
  }
  function render() {
    if (destroyed) return;
    const status = statusNow();
    shownSig = `${active?.id || ''}|${loading?.id || ''}|${status}`;
    showModel3dPanel(panel, {
      on,
      style,
      dance,
      morph,
      pool,
      bars,
      opacity: opacityPct,
      scale: scalePct,
      placement: extra.placement.value,
      blend: extra.blend.value,
      rigMode: extra.rigMode.value,
      rigEnergy: extra.rigEnergy.value,
      activeAnimated: Boolean(on && active && (active.animated === true || mesh?.rig)),
      sources,
      saved,
      results,
      builtinTotal,
      userPackTotal,
      userPackReady,
      userPackFolder,
      userPackFolders,
      searching,
      searchNote: searchNoteText(),
      active: on ? active : null,
      status,
      loadingTitle: status === 'loading' ? (loading?.title || '') : '',
      isActiveSaved: Boolean(active && saved.some((item) => item.id === active.id)),
    });
    summarize('model3d', model3dSummary(on, style, activeStyle));
  }
  panel.input.value = query;
  wireModel3dPanel(panel, listen, {
    on: (value) => setOn(value),
    style: (id) => setChoice('style', id),
    dance: (id) => setChoice('dance', id),
    morph: (id) => setChoice('morph', id),
    pool: setPool,
    bars: setBars,
    opacity: setOpacity,
    scale: setScale,
    placement: (id) => setChoice('placement', id),
    blend: (id) => setChoice('blend', id),
    rigMode: (id) => setChoice('rigMode', id),
    rigEnergy: (id) => setChoice('rigEnergy', id),
    toggleSource,
    onUserPackFolder: setUserPackFolder,
    open: openFile,
    file: loadFile,
    search,
    next: () => nextModel(),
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
    packsDrawer,
    applySettings,
    stats,
    tick,
    setOn,
    setStyle: (id) => setChoice('style', id),
    setDance: (id) => setChoice('dance', id),
    setMorph: (id) => setChoice('morph', id),
    setPool,
    setBars,
    setOpacity,
    setScale,
    setPlacement: (id) => setChoice('placement', id),
    setBlend: (id) => setChoice('blend', id),
    setRigMode: (id) => setChoice('rigMode', id),
    setRigEnergy: (id) => setChoice('rigEnergy', id),
    setBrightness,
    setSources,
    toggleSource,
    setUserPackFolder,
    search,
    next: (options) => nextModel(options),
    cancelAutomatic,
    play,
    playSaved,
    playCard,
    add,
    remove,
    save: saveActive,
    hide,
    openFile,
    loadFile,
    resize,
    redraw,
    refreshArtwork,
    /** The Conductor (conductor.js) this controller follows, or null. */
    setConductor(next) { conductor = next && typeof next === 'object' ? next : null; },
    /** Bar counting starts afresh (a pause, the notice, a hidden window). */
    suspend() { lastBars = lastClock = tickTime = Number.NaN; },
    /** The scene's context went (ours is its own): nothing to do but count afresh. */
    contextLost() { lastBars = lastClock = tickTime = Number.NaN; },
    get on() { return on; },
    get style() { return style; },
    get dance() { return dance; },
    get morph() { return morph; },
    get activeStyle() { return activeStyle; },
    get activeDance() { return activeDance; },
    get activeMorph() { return activeMorph; },
    get pool() { return pool; },
    get bars() { return bars; },
    get opacity() { return opacityPct; },
    get scale() { return scalePct; },
    get placement() { return extra.placement.value; },
    get blend() { return extra.blend.value; },
    get rigMode() { return extra.rigMode.value; },
    get rigEnergy() { return extra.rigEnergy.value; },
    get activePlacement() { return extra.placement.active; },
    get activeRigMode() { return extra.rigMode.active; },
    get activeRigEnergy() { return extra.rigEnergy.active; },
    /** The Layer blend in use ('normal' | 'screen' | 'lighten'), for the snapshot. */
    get blendMode() { return extra.blend.active; },
    get sources() { return sources.slice(); },
    get query() { return query; },
    get saved() { return saved; },
    get hidden() { return hidden; },
    get results() { return results; },
    /** Every model of the last search (results: those of the chosen folder). */
    get allResults() { return allResults; },
    /** The Folders pill pressed ('' for All) and the folders to choose from. */
    get userPackFolder() { return userPackFolder; },
    get userPackFolders() { return userPackFolders; },
    get queue() { return queue; },
    /** Built-in's total model count (null until read). */
    get builtinTotal() { return builtinTotal; },
    /** My 3D Folder's model count (null until read). */
    get userPackTotal() { return userPackTotal; },
    get active() { return active; },
    get mesh() { return mesh; },
    get loading() { return loading; },
    get status() { return statusNow(); },
    get canvas() { return canvas; },
    get renderer() { return renderer; },
    get needsFrames() { return !destroyed && on && !rendererFailed; },
    destroy() {
      if (destroyed) return;
      cancelLoad();
      cancelSearches();
      dropRenderer();
      packsDrawer.destroy();
      destroyed = true;
      mesh = null;
    },
  };
}
