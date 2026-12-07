/**
 * 3D Overlays: the controller (index.js makes one with the panel's makers).
 * It owns the overlay's own canvas (made the first time the overlays are on,
 * hidden and emptied while they are off), the renderer (model3d-renderer.js),
 * the search and loading (model3d-search.js) and the panel section
 * (model3d-panel.js).
 *
 *   Off (the default)  nothing is made, searched or drawn.
 *   On                 a built-in form shows at once; Free-Flow then takes
 *                      models from the last search (all chosen sources), a
 *                      new one every N bars or on Next; My 3D Models plays
 *                      only the models added. A download that fails falls
 *                      back to a built-in form.
 *
 * Look, Dance and Morph may each be Shuffle: a new one (never the same twice
 * in a row) is rolled whenever a model becomes the one shown.
 */

import {
  VISUALIZER_3D_BARS, VISUALIZER_3D_DANCES, VISUALIZER_3D_MORPHS, VISUALIZER_3D_POOLS, VISUALIZER_3D_SAVED_MAX,
  VISUALIZER_3D_SHUFFLE, VISUALIZER_3D_SOURCES, VISUALIZER_3D_STYLES, normalizeVisualizer3dHidden, normalizeVisualizer3dOpacity,
  normalizeVisualizer3dSaved, normalizeVisualizer3dSources, normalizeVisualizerExtras,
} from '../lib/visualizer-settings.js';
import { BUILTIN_3D_MODELS } from './model3d-builtin.js';
import { createModel3dRenderer } from './model3d-renderer.js';
import { loadLocalModel3dFile, loadModel3dMesh, MODEL3D_CACHE_MAX, searchModels3d } from './model3d-search.js';
import {
  buildModel3dPanel, model3dSummary, showModel3dPanel, wireModel3dPanel,
} from './model3d-panel.js';

/** How long a failed search waits before Free-Flow asks again (ms). */
export const MODEL3D_SEARCH_RETRY_MS = 30000;
/** How often the playing cover is looked up for Live Album Art 3D (ms). */
export const MODEL3D_ART_CHECK_MS = 1000;
/** The overlay canvas's longest side (pixels): a big window draws it smaller. */
export const MODEL3D_MAX_SIDE = 1920;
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

/** The fields My 3D Models keeps of a card. */
function compactModel(card) {
  return {
    id: card.id, source: card.source, title: card.title, url: card.url || '', format: card.format || 'glb', identifier: card.identifier || '',
  };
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
 * @param {object} [options.deps]  searchModels3d, loadModel3dMesh,
 *        loadLocalModel3dFile, createModel3dRenderer (tests)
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

  /** One of `list` other than `previous` (Shuffle never repeats at once). */
  const roll = (list, previous) => {
    const options = list.filter((id) => id !== previous);
    return options[Math.min(options.length - 1, Math.floor(random() * options.length))] || list[0];
  };
  let activeStyle = style === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_STYLES, '') : style;
  let activeDance = dance === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_DANCES, '') : dance;
  let activeMorph = morph === VISUALIZER_3D_SHUFFLE ? roll(VISUALIZER_3D_MORPHS, '') : morph;
  function rollShuffles() {
    if (style === VISUALIZER_3D_SHUFFLE) activeStyle = roll(VISUALIZER_3D_STYLES, activeStyle);
    if (dance === VISUALIZER_3D_SHUFFLE) activeDance = roll(VISUALIZER_3D_DANCES, activeDance);
    if (morph === VISUALIZER_3D_SHUFFLE) activeMorph = roll(VISUALIZER_3D_MORPHS, activeMorph);
  }

  let results = [];
  let queue = [];
  let savedAt = -1;
  let builtinAt = -1;
  let active = null; // the card shown
  let mesh = null; // its mesh
  let loading = null; // the card being loaded
  let loadToken = 0;
  let loadAbort = null;
  let note = ''; // 'failed' | 'local': until the next change
  let searching = false;
  let searchNote = '';
  let searchAbort = null;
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
  const stats = { loads: 0, failed: 0, changes: 0, draws: 0, searches: 0 };

  const panel = buildModel3dPanel({ el, selectField, checkField, section });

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

  function cancelLoad() {
    loadToken += 1;
    loadAbort?.abort();
    loadAbort = null;
    loading = null;
  }

  /** Shows `card` once its mesh is ready (the one shown stays until then).
   *  Resolves true when it is shown. */
  function loadCard(card) {
    if (!card || destroyed) return Promise.resolve(false);
    cancelLoad();
    const token = loadToken;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    loadAbort = controller;
    loading = card;
    note = '';
    render();
    return Promise.resolve()
      .then(() => loadFn(card, { signal: controller?.signal }))
      .then((next) => {
        if (token !== loadToken || destroyed) return false;
        loading = null;
        loadAbort = null;
        active = card;
        mesh = next;
        renderer?.setMesh(next);
        artCheckAt = -Infinity;
        units = 0;
        stats.loads += 1;
        stats.changes += 1;
        rollShuffles();
        redraw();
        render();
        return true;
      }, (error) => {
        if (token !== loadToken || destroyed) return false;
        loading = null;
        loadAbort = null;
        if (error?.name === 'AbortError') {
          render();
          return false;
        }
        stats.failed += 1;
        // A download that fails: a built-in form shows instead.
        if (card.source !== 'builtin') {
          const fallback = nextBuiltin();
          if (fallback) {
            return loadCard(fallback).then(() => {
              if (token + 1 === loadToken) note = card.source === 'local' ? 'local' : 'failed';
              render();
              return false;
            });
          }
        }
        note = card.source === 'local' ? 'local' : 'failed';
        render();
        return false;
      });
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
  function showBuiltin() {
    const card = nextBuiltin();
    return card ? loadCard(card) : Promise.resolve(false);
  }

  /** The next model: My 3D Models in turn, else Free-Flow's queue (asking
   *  the search for more when it is empty). */
  function nextModel() {
    if (destroyed || !on) return Promise.resolve(false);
    units = 0;
    refillRetryAt = -Infinity;
    const list = pool === 'saved' ? savedPlayable() : [];
    if (list.length) {
      for (let tries = 0; tries < list.length; tries += 1) {
        savedAt = (savedAt + 1) % list.length;
        if (list[savedAt].id !== active?.id || list.length === 1) return loadCard(list[savedAt]);
      }
    }
    while (queue.length) {
      const card = queue.shift();
      if (!isHidden(card.id) && card.id !== active?.id) return loadCard(card);
    }
    const pending = refill();
    if (builtins().length) return showBuiltin();
    const token = loadToken;
    return pending?.then(() => (token === loadToken && queue.length ? nextModel() : false)) ?? Promise.resolve(false);
  }

  function searchOptions(signal) {
    return {
      sources: sources.slice(), query, hidden: hidden.slice(), limit: 24, signal,
    };
  }
  /** Free-Flow asks the search for more while the current model remains usable. */
  function refill() {
    if (destroyed || !on || !canPlay() || (pool === 'saved' && savedPlayable().length)) return;
    if (refillPending) return refillPending;
    if (searchAbort || clock() < refillRetryAt) return;
    const controller = typeof AbortController === 'function' ? new AbortController() : { signal: undefined, abort() {} };
    refillAbort = controller;
    stats.searches += 1;
    refillPending = Promise.resolve()
      .then(() => searchFn({ ...searchOptions(controller.signal), deps: deps.searchDeps }))
      .then((list) => {
        if (refillAbort !== controller || destroyed) return false;
        const fresh = (Array.isArray(list) ? list : []).filter((card) => !isHidden(card.id) && card.id !== active?.id);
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
   *  changes, the cover, and the 3D picture itself. */
  function tick(state, {
    bars: barCount = Number.NaN, music = null, brightness: frameBrightness, reducedMotion = false,
  } = {}) {
    // Before the notice is accepted: no canvas, no context, no request.
    if (destroyed || !on || !state || rendererFailed || !canPlay()) return;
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
      units += step;
      if (units >= bars && !loading) nextModel();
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
      const drawn = drawer.draw(state, {
        style: activeStyle,
        dance: activeDance,
        morph: activeMorph,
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
      const first = builtins().length ? showBuiltin() : nextModel();
      if (loading?.source === 'builtin' && pool === 'saved' && savedPlayable().length) {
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
  function setSources(list) {
    if (destroyed) return;
    const next = normalizeVisualizer3dSources(list);
    if (next.length === sources.length && next.every((id, index) => id === sources[index])) {
      render();
      return;
    }
    sources = next;
    if (loading && loading.source !== 'local' && !sources.includes(loading.source) && loading.source !== 'builtin') cancelLoad();
    cancelSearches();
    results = [];
    queue = [];
    searchNote = '';
    refillRetryAt = -Infinity;
    persist({ visualizer3dSources: sources.slice() });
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
      setSources(sources.filter((other) => other !== id));
    } else setSources([...sources, id]);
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
    return Promise.resolve()
      .then(() => searchFn({ ...searchOptions(controller.signal), deps: deps.searchDeps }))
      .then((list) => {
        if (searchAbort !== controller || destroyed) return results;
        results = (Array.isArray(list) ? list : []).filter((card) => !isHidden(card.id));
        searchNote = results.length ? '' : 'noResults';
        queue = shuffled(results, random);
        refillRetryAt = results.length ? -Infinity : clock() + MODEL3D_SEARCH_RETRY_MS;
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
    results = results.filter((card) => card.id !== id);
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
        const others = results.filter((item) => item.source !== 'local');
        const recent = results.filter((item) => item.source === 'local' && item.id !== card.id).slice(0, MODEL3D_CACHE_MAX - 1);
        results = [card, ...recent, ...others];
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
        results = [];
        queue = [];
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
      results = results.filter((card) => !isHidden(card.id));
      queue = queue.filter((card) => !isHidden(card.id));
      setSources(settings.visualizer3dSources);
      setChoice('style', settings.visualizer3dStyle);
      setChoice('dance', settings.visualizer3dDance);
      setChoice('morph', settings.visualizer3dMorph);
      setPool(settings.visualizer3dPool);
      setBars(settings.visualizer3dBars);
      setOpacity(settings.visualizer3dOpacity);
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
      sources,
      saved,
      results,
      searching,
      searchNote: searchNote === 'noResults' ? 'No 3D models found. Try another search or source.'
        : (searchNote === 'searchFailed' ? 'The search did not work. Check the connection and try again.' : ''),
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
    toggleSource,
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
    setBrightness,
    setSources,
    toggleSource,
    search,
    next: () => nextModel(),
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
    refreshArtwork,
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
    get sources() { return sources.slice(); },
    get query() { return query; },
    get saved() { return saved; },
    get hidden() { return hidden; },
    get results() { return results; },
    get queue() { return queue; },
    get active() { return active; },
    get mesh() { return mesh; },
    get loading() { return loading; },
    get status() { return statusNow(); },
    get canvas() { return canvas; },
    get renderer() { return renderer; },
    get needsFrames() { return !destroyed && on && !rendererFailed; },
    destroy() {
      if (destroyed) return;
      loadToken += 1;
      loadAbort?.abort();
      cancelSearches();
      dropRenderer();
      destroyed = true;
      mesh = null;
    },
  };
}
