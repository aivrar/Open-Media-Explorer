/**
 * The overlays' bookkeeping for the Visualizer tab (moved out of index.js):
 * how the choice is read, capped, trimmed and changed by hand, and the layer
 * the tab draws them on. The tab keeps the state and the order of events
 * (index.js syncOverlays, applyOverlays, changeOverlays); these helpers take
 * what they need and return what changes.
 */

import {
  OVERLAY_COMBINED_MAX, OVERLAY_COST_UNITS, OVERLAY_GPU_MAX, OVERLAY_MAX, OVERLAY_MAX_BY_QUALITY, PLAIN_BLEND,
  cappedOverlays, isBlendIn, isGpuOverlay, normalizeBlend, overlayCapsFor,
  overlayOrder, overlayRow, overlayToken, overlaysDrawnFor, overlaysKey, parseOverlayToken, readOverlayToken,
} from './overlay-catalog.js';
import { createFlashGate, createOverlayLayer } from './overlay-layer.js';
import { createShaderOverlayLayer } from './shader-overlay-layer.js';
import {
  VISUALIZER_OVERLAY_MOTION_SHUFFLE, VISUALIZER_OVERLAY_POOLS, normalizeVisualizerOverlayFavourites, normalizeVisualizerOverlayMotion,
} from '../lib/visualizer-settings.js';
import { OVERLAY_CINEMA_MODES } from './overlay-motion.js';
import { overlayDensityProfile } from './overlay-density.js';
import {
  formatOverlayFavourite, parseOverlayFavourite, removeOverlayFavourite, toggleOverlayFavourite,
} from './overlay-favourites.js';

/** Some overlay in `drawn` ([{ id }]) is on a canvas sheet the Motion can
 *  move: drawn on the canvas (not a GPU shader) and not anchored to the
 *  screen. None (no overlays yet): true, the Motion is not grayed out. */
export function overlaysMotionApplies(drawn) {
  const list = Array.isArray(drawn) ? drawn : [];
  return !list.length || list.some((item) => !isGpuOverlay(item?.id) && overlayRow(item?.id) && !overlayRow(item.id).anchored);
}

/** Most overlays at quality `quality`: the canvas ones it allows
 *  (overlay-catalog.js OVERLAY_MAX_BY_QUALITY) and the GPU ones
 *  (OVERLAY_GPU_MAX), OVERLAY_COMBINED_MAX at most. Each kind is held to its
 *  own cap as well (overlayCapsFor, with the quality). */
export function overlayMaxFor(quality) {
  const canvas = Math.min(OVERLAY_MAX, OVERLAY_MAX_BY_QUALITY[quality] ?? OVERLAY_MAX);
  return Math.min(OVERLAY_COMBINED_MAX, canvas + (OVERLAY_GPU_MAX[quality] ?? OVERLAY_GPU_MAX.medium));
}

/** `list` ([{ id, blend }]) in the catalog's order, blends normalized. */
export const chosenOf = (list) => overlayOrder(list).map((item) => ({ id: item.id, blend: normalizeBlend(item.blend) }));

/** Keep saved selections this build cannot edit when another overlay changes. */
export function manualOverlayTokens(list, saved, failed, blendChanged = null) {
  const opaque = new Map();
  for (const token of saved) {
    const item = readOverlayToken(token);
    if (item && (!overlayRow(item.id) || !parseOverlayToken(token))) opaque.set(item.id, token);
  }
  const known = chosenOf(list).filter((item) => !failed.includes(item.id)).map((item) => {
    const token = overlayToken(item);
    return item.id !== blendChanged && token === item.id ? opaque.get(item.id) || token : token;
  });
  return known.concat([...opaque].filter(([id]) => !overlayRow(id)).map(([, token]) => token));
}

/** The `most` lightest of `list` ({ id }), lightest first: the heaviest go
 *  first when there are too many (each kind within its cap at `quality`:
 *  overlay-catalog.js cappedOverlays). */
export function lightestOverlays(list, most, quality = null) {
  const sorted = [...list]
    .sort((a, b) => OVERLAY_COST_UNITS[overlayRow(a.id).cost] - OVERLAY_COST_UNITS[overlayRow(b.id).cost]);
  return cappedOverlays(sorted, most, quality);
}

/** What the layer draws, values included: the same overlays with other
 *  values are another drawing (overlaysKey alone is their identity). */
export const overlayStateOf = (drawn) => `${overlaysKey(drawn)}#${JSON.stringify(drawn.map((item) => item.values))}`;

/** The chosen overlays (`combo`, when `on`) as scene `entry` allows them
 *  (overlaysDrawnFor), with their values: `allowed`, and `drawn`, at most
 *  `most` of them (the heaviest left out first). One that could not be drawn
 *  here (`failed`) holds no slot. Each kind (canvas, GPU) is also held to
 *  its own cap at `quality` (overlayCapsFor). */
export function planOverlays({
  entry, on, combo, failed, most, quality = null,
}) {
  const made = on && combo ? combo.items.filter((item) => !failed.includes(item.id)) : [];
  const values = new Map(made.map((item) => [item.id, item.values]));
  const allowed = (entry?.devOnly ? [] : overlaysDrawnFor(entry, made)).map((item) => ({ ...item, values: values.get(item.id) || {} }));
  const top = Math.max(0, most);
  const keep = new Set(lightestOverlays(allowed, top, quality));
  if (keep.size === allowed.length) return { allowed, drawn: allowed };
  return { allowed, drawn: allowed.filter((item) => keep.has(item)) };
}

/** A set the shuffle made (`combo`) less those the cap left out of `drawn`
 *  (one that failed here stays: its note still shows); null when none is
 *  left. */
export function withoutCapped(combo, allowed, drawn) {
  const left = allowed.filter((item) => !drawn.some((other) => other.id === item.id)).map((item) => item.id);
  const kept = combo.items.filter((item) => !left.includes(item.id));
  return kept.length ? { ...combo, items: kept, ids: kept.map((item) => item.id), key: overlaysKey(kept) } : null;
}

/** Overlays `list` ([{ id, blend }] or tokens) as a set from `shuffle`, at
 *  most `most`; those already in `current` keep their values unless
 *  `fresh`. */
export function overlayComboFrom(shuffle, list, {
  most, current = null, fresh = false, quality = null,
}) {
  const items = (Array.isArray(list) ? list : []).map((item) => (typeof item === 'string' ? readOverlayToken(item) : item)).filter(Boolean);
  const combo = shuffle.build(cappedOverlays(chosenOf(items), most, quality));
  if (!fresh && current) {
    for (const item of combo.items) {
      const old = current.items.find((other) => other.id === item.id);
      if (old) item.values = old.values;
    }
  }
  return combo;
}

/** `combo` with the styles picked by hand (`picked`: id -> style). */
export function withPickedStyles(combo, picked) {
  if (!combo?.items || !picked.size) return combo;
  const items = combo.items.map((item) => (picked.has(item.id)
    ? { ...item, values: { ...item.values, style: picked.get(item.id) } }
    : item));
  return { ...combo, items };
}

/** The choice (`chosen`) with overlay `id` switched on or off by hand; null
 *  when it cannot be switched on (it failed here, or `most` are on). One
 *  that could not be drawn here leaves the choice with the next tick. */
export function toggledOverlays(chosen, id, on, { failed, most, quality = null }) {
  const list = chosen.filter((item) => item.id !== id && !failed.includes(item.id));
  if (on) {
    if (failed.includes(id)) return null;
    if (list.length >= most) return null;
    // Its kind (canvas or GPU) has room too.
    const caps = overlayCapsFor(most, quality);
    const gpu = isGpuOverlay(id);
    if (list.filter((item) => isGpuOverlay(item.id) === gpu).length >= (gpu ? caps.gpu : caps.canvas)) return null;
    list.push({ id, blend: { ...PLAIN_BLEND } });
  }
  return list;
}

/** The choice with overlay `id` blended in as `next` (normalized): only one
 *  canvas overlay is blended in at a time, the other canvas ones go back to
 *  plain on top. `taken`: the blend-in was taken from another overlay. A GPU
 *  overlay has a pass of its own: its blend changes nothing else. */
export function blendedOverlays(chosen, id, next) {
  if (isGpuOverlay(id)) {
    return { list: chosen.map((item) => (item.id === id ? { id, blend: next } : item)), taken: false };
  }
  const takes = (item) => item.id !== id && !isGpuOverlay(item.id);
  const taken = isBlendIn(next) && chosen.some((item) => takes(item) && isBlendIn(item.blend));
  const list = chosen.map((item) => {
    if (item.id === id) return { id, blend: next };
    return { id: item.id, blend: isBlendIn(next) && takes(item) ? { ...PLAIN_BLEND } : item.blend };
  });
  return { list, taken };
}

/** A Style choice (`value`, 'any' or a number) for overlay `id`: its style,
 *  or null for the shuffle's choice ('any' or one it does not have). */
export function pickedStyleOf(id, value) {
  const count = overlayRow(id)?.styles?.length || 0;
  const style = value === 'any' ? -1 : Number(value);
  return Number.isInteger(style) && style >= 0 && style < count ? style : null;
}

/** The blend-in on `layer`'s picture now, if scene `entry` does not allow it
 *  as it is (a calm or fxNone scene came in), goes at once: it is not
 *  blended over this scene even for the fade out. */
export function dropBlendNotAllowed(layer, entry, planned = []) {
  // The GPU overlays drawn now that the scene does not allow as they are
  // (none on fxNone; fxCalm: soft, no mask, no bending) go at once too.
  // One allowed as it is follows the scene's calm (its refraction off on an
  // fxCalm scene, on again off it) at once.
  const gpuShown = layer?.gpuItems || [];
  const notAllowed = gpuShown.filter((item) => {
    const allowed = overlaysDrawnFor(entry, [item])[0];
    if (!allowed || overlayToken(allowed) !== overlayToken(item)) return true;
    if ((allowed.calm === true) !== (item.calm === true)) layer.calmGpu?.(item.id, allowed.calm === true);
    return false;
  });
  if (notAllowed.length) layer.dropGpu(notAllowed.map((item) => item.id));
  for (const item of planned) if (isGpuOverlay(item.id)) layer?.calmGpu(item.id, item.calm === true);
  const shownBlend = layer?.blendSheet;
  if (!shownBlend) return;
  const asShown = { id: shownBlend.id, blend: shownBlend.blend };
  const allowed = overlaysDrawnFor(entry, [asShown])[0];
  if (!allowed || overlayToken(allowed) !== overlayToken(asShown)) layer.dropBlend();
}

/** Saved styles (`saved`: id -> style) the overlays still have, as a Map. */
export function pickedStylesFrom(saved) {
  return new Map(Object.entries(saved || {})
    .filter(([id, style]) => style < (overlayRow(id)?.styles?.length || 0)));
}

/** Replaces `picked` with the styles in `saved`; true when any entry changed. */
export function syncPickedStyles(picked, saved) {
  const next = pickedStylesFrom(saved);
  const changed = next.size !== picked.size || [...next].some(([id, style]) => picked.get(id) !== style);
  if (!changed) return false;
  picked.clear();
  for (const [id, style] of next) picked.set(id, style);
  return true;
}

/** Replaces `set` with the ids in `next`; true when the membership changed. */
export function syncFoldedSet(set, next) {
  const list = Array.isArray(next) ? next : [];
  if (list.length === set.size && list.every((id) => set.has(id))) return false;
  set.clear();
  for (const id of list) set.add(id);
  return true;
}

/** Applies external overlay settings to the tab's state and refreshes active
 *  overlays or a held picture when parameters change while overlays are on. */
export function applyOverlaySettings(more, state, hooks) {
  const glowChanged = more.visualizerOverlayGlow !== state.glowOn;
  const densityChanged = more.visualizerOverlayDensity !== state.density;
  const timingChanged = more.visualizerOverlayTiming !== state.timing;
  const setChanged = JSON.stringify(more.visualizerOverlaySetAll) !== JSON.stringify(state.set);
  const styleChanged = syncPickedStyles(state.stylePicked, more.visualizerOverlayStyles);
  const motionBefore = state.favs.motion.choice;
  hooks.update();
  const favouritesChanged = state.favs.follow(more);
  const motionChanged = state.favs.motion.choice !== motionBefore;
  const onChanged = more.visualizerOverlays !== state.on;
  if (onChanged) hooks.setOn(more.visualizerOverlays);
  hooks.showChoice();
  if (!onChanged && more.visualizerOverlays) {
    if (setChanged) hooks.applySet(more.visualizerOverlaySetAll);
    else if (styleChanged && state.chosen.length) hooks.reapplyStyles();
    else if (densityChanged && more.visualizerOverlayShuffle) hooks.newOverlays();
    if (glowChanged || motionChanged) hooks.redrawIfHeld();
  }
  if (timingChanged) hooks.resetReroll?.();
  if (favouritesChanged || styleChanged) hooks.showOverlays();
}

/** How many bars between overlay shuffle rolls: explicit N bars when chosen,
 *  else the density's default (0 in Normal, 8 in Wild). */
export function overlayRerollBars(timing, density) {
  return typeof timing === 'number' && timing > 0 ? timing : overlayDensityProfile(density).reRollBars;
}

/** A fresh overlay set every `every` bars (overlayRerollBars) while on:
 *  step(bars, on, every) is true on the frame the bar clock (drift.js,
 *  counting bars) crosses into the next stretch. Off, no clock or 0 bars:
 *  nothing, and the count starts again when it comes on. */
export function createOverlayReroll() {
  let mark = null;
  let lastEvery = 0;
  return {
    step(bars, on, every) {
      if (!on || !(every > 0) || !Number.isFinite(bars)) { mark = null; lastEvery = 0; return false; }
      const stretch = Math.floor(bars / every);
      if (mark === null || every !== lastEvery || stretch === mark) { mark = stretch; lastEvery = every; return false; }
      mark = stretch;
      return true;
    },
    reset() { mark = null; lastEvery = 0; },
    get mark() { return mark; },
  };
}

/* ---- Saved overlay sets (overhaul phase 3, overlay-favourites.js) ---- */

/** Where a scene's overlays come from: 'scene' when the scene shuffle draws
 *  from the favorites (`scenePool`) and the scene favorite picked
 *  (`sceneFavourite`) has overlays of its own (they win); else the overlay
 *  shuffle's pool: 'favourites' with saved sets, 'all' otherwise. */
export function overlaySourceFor({
  scenePool, sceneFavourite, pool, favourites,
}) {
  if (scenePool === 'favourites' && sceneFavourite?.overlays?.length) return 'scene';
  return pool === 'favourites' && Array.isArray(favourites) && favourites.length ? 'favourites' : 'all';
}

/** The settings of `items` drawn from `seed` match the ones of `combo`'s
 *  items (a Style picked by hand aside: it is put on again either way). */
function seedReproduces(shuffle, combo, seed) {
  const again = shuffle.buildSeeded(combo.items, seed);
  const plain = (values) => JSON.stringify(Object.entries(values || {}).filter(([name]) => name !== 'style'));
  return again.items.length === combo.items.length
    && again.items.every((item, at) => item.id === combo.items[at].id && plain(item.values) === plain(combo.items[at].values));
}

/** The saved set's string for the set made now (`combo`), with its seed when
 *  that seed gives its settings again (a set the shuffle made and nothing cut
 *  since); null for none. */
export function overlayFavouriteOf(shuffle, combo) {
  if (!combo?.items?.length) return null;
  const seed = combo.seed && seedReproduces(shuffle, combo, combo.seed) ? combo.seed : null;
  return formatOverlayFavourite(combo.items, seed);
}

/** A saved set (`entry`) as a set to make now, its settings from its seed
 *  (a fresh one when it has none). Not capped here: what is drawn is
 *  (planOverlays), and it is not the set chosen by hand. */
export function overlayFavouriteComboFrom(shuffle, entry) {
  const parsed = parseOverlayFavourite(entry);
  if (!parsed) return null;
  const items = parsed.tokens.map(readOverlayToken).filter((item) => item && overlayRow(item.id));
  if (!items.length) return null;
  const { shared, ...combo } = shuffle.buildSeeded(items, parsed.seed);
  return { ...combo, favourite: entry };
}

/** The overlays' Motion (visualizerOverlayMotion) from the settings `extras`:
 *  `choice` as chosen ('shuffle' or a mode), `active` the mode the sheets
 *  move by now. With Shuffle, roll() picks a fresh cinematic mode
 *  (OVERLAY_CINEMA_MODES), never the same twice running; `save(partial)`
 *  keeps a change made by hand. */
export function createOverlayMotionState({ extras, save, random = Math.random } = {}) {
  let choice = normalizeVisualizerOverlayMotion(extras?.visualizerOverlayMotion);
  const fresh = (not) => {
    const pool = OVERLAY_CINEMA_MODES.filter((id) => id !== not);
    const at = Math.floor((Number(random()) || 0) * pool.length);
    return pool[Math.min(pool.length - 1, Math.max(0, at))];
  };
  const pick = (previous) => (choice === VISUALIZER_OVERLAY_MOTION_SHUFFLE ? fresh(previous) : choice);
  let active = pick('');
  return {
    get choice() { return choice; },
    get active() { return active; },
    get shuffled() { return choice === VISUALIZER_OVERLAY_MOTION_SHUFFLE; },
    /** A new overlay set: with Shuffle, a fresh mode. Returns the mode now. */
    roll() {
      if (choice === VISUALIZER_OVERLAY_MOTION_SHUFFLE) active = fresh(active);
      return active;
    },
    /** Chosen by hand: true when it changed (saved). Shuffle rolls at once. */
    set(value) {
      const next = normalizeVisualizerOverlayMotion(value);
      if (next !== value || next === choice) return false;
      choice = next;
      active = pick(active);
      save?.({ visualizerOverlayMotion: choice });
      return true;
    },
    /** Follow settings loaded elsewhere without saving them again. */
    follow(next) {
      const value = normalizeVisualizerOverlayMotion(next?.visualizerOverlayMotion);
      if (value === choice) return false;
      choice = value;
      active = pick(active);
      return true;
    },
  };
}

/** The saved overlay sets and the overlay shuffle's pool, from the settings
 *  `extras` (normalizeVisualizerExtras); `save(partial)` keeps a change.
 *  `motion` is the overlays' Motion (createOverlayMotionState), kept here
 *  as it follows the same settings. */
export function createOverlayFavouritesState({ extras, save, random = Math.random }) {
  const poolOf = (value) => VISUALIZER_OVERLAY_POOLS.includes(value) ? value : 'all';
  let list = normalizeVisualizerOverlayFavourites(extras?.visualizerOverlayFavourites);
  let pool = poolOf(extras?.visualizerOverlayPool);
  const motion = createOverlayMotionState({ extras, save, random });
  return {
    motion,
    get list() { return list.slice(); },
    get pool() { return pool; },
    /** What the overlay shuffle's next() takes. */
    context() { return { pool, favourites: list.slice() }; },
    /** Follow settings loaded elsewhere without saving them again. True
     *  when the pool or the saved sets changed (the Motion follows too). */
    follow(next) {
      motion.follow(next);
      const nextPool = poolOf(next.visualizerOverlayPool);
      const nextList = normalizeVisualizerOverlayFavourites(next.visualizerOverlayFavourites);
      const changed = nextPool !== pool || nextList.length !== list.length || nextList.some((entry, i) => entry !== list[i]);
      pool = nextPool;
      list = nextList;
      return changed;
    },
    /** The pool chosen: true when it changed. */
    setPool(next) {
      const value = poolOf(next);
      if (value === pool) return false;
      pool = value;
      save?.({ visualizerOverlayPool: pool });
      return true;
    },
    /** The set made now (`combo`, with `shuffle` to check its seed) starred,
     *  or taken off when it is there (overlay-favourites.js). */
    toggle(shuffle, combo) {
      const entry = overlayFavouriteOf(shuffle, combo);
      const result = toggleOverlayFavourite(list, entry || '');
      if (result.entry) {
        list = result.list;
        save?.({ visualizerOverlayFavourites: list.slice() });
      }
      return result;
    },
    remove(entry) {
      const next = removeOverlayFavourite(list, entry);
      if (next.length === list.length) return false;
      list = next;
      save?.({ visualizerOverlayFavourites: list.slice() });
      return true;
    },
  };
}

/** The layer the tab draws overlays on (overlay-layer.js), its hits through
 *  the flash limiter: `bridge()` the reactor bridge, `sources()` the
 *  limiter's output now. With the bridge's musical clock (music()), hits
 *  pass on its rhythm grid (overlay-sync.js); with `arbiter`
 *  (createFlashArbiter) they share admissions with the trigger effects. With `chain` (fx-chain.js),
 *  the GPU overlays are drawn as its passes (withShaderOverlays). With
 *  `motion` (createOverlayMotionState) the sheets move by its mode. */
export function makeOverlayLayer({
  canvas, doc, loadModule, bridge, sources, onError, onReady, chain = null, arbiter = null, motion = null,
}) {
  const gate = createFlashGate({
    reactor: () => bridge()?.reactor || null,
    charge: () => (bridge() ? bridge().charge() : true),
    sources,
    music: () => (bridge()?.music ? bridge().music() : null),
    arbiter, // one admission shared with the trigger effects (overlay-sync.js)
  });
  const layer = createOverlayLayer({
    topCanvas: canvas,
    makeCanvas: () => doc.createElement('canvas'),
    loadModule,
    gate,
    onError: (error) => {
      console.error('visualizer: overlays:', error);
      onError(error);
    },
    onReady,
  });
  return withShaderOverlays(layer, createShaderOverlayLayer(), chain, motion);
}

/** The canvas overlay layer (`layer`, overlay-layer.js) and the GPU one
 *  (`shaders`, shader-overlay-layer.js) as one: the same API the tab uses,
 *  the GPU items of each set routed to `shaders` (never to a canvas sheet)
 *  and the rest to `layer`; `shaders` stepped once per drawn frame, only
 *  while it has items, with the drift depth, trip and quality the tab gives
 *  the canvas layer. Its active layers go to `chain` (setGpuOverlays). With
 *  `motion` (createOverlayMotionState): every new set rolls its Shuffle, and
 *  each move takes its mode now. */
export function withShaderOverlays(layer, shaders, chain = null, motion = null) {
  let depth = 0;
  let quality = 'medium';
  chain?.setGpuOverlays(shaders.activeLayers);
  const both = Object.create(layer);
  Object.defineProperties(both, {
    on: { get: () => layer.on || shaders.on },
    drawn: { get: () => (shaders.items.length ? [...layer.drawn, ...shaders.items] : layer.drawn) },
    gpuItems: { get: () => shaders.items },
    shaders: { value: shaders },
  });
  return Object.assign(both, {
    set(list, options = {}) {
      const all = Array.isArray(list) ? list : [];
      if (motion && all.length) motion.roll();
      layer.set(all.filter((item) => !isGpuOverlay(item?.id)), options);
      shaders.set(all.filter((item) => isGpuOverlay(item?.id)), options);
    },
    render(time, dt, sources, drive = null) {
      const drew = layer.render(time, dt, sources, drive);
      const stepped = shaders.on ? shaders.step(time, dt, sources, drive, depth, quality) : false;
      return drew || stepped;
    },
    move(bars, nextDepth) {
      depth = Number(nextDepth) || 0;
      if (motion && layer.motionMode !== motion.active) layer.setMotionMode?.(motion.active);
      return layer.move(bars, nextDepth);
    },
    trip(next, bars, nextDepth) {
      shaders.setTrip(next || null);
      return layer.trip(next, bars, nextDepth);
    },
    resize(w, h, nextQuality = quality) {
      quality = nextQuality;
      return layer.resize(w, h, nextQuality);
    },
    setQuality(next) {
      quality = next;
      return layer.setQuality(next);
    },
    /** GPU overlays `ids` taken off at once (no fade). */
    dropGpu(ids) { return shaders.drop(ids); },
    /** GPU overlay `id` on a calm scene or not (its refraction), at once. */
    calmGpu(id, calm) { return shaders.setCalm(id, calm); },
    free() {
      layer.free();
      shaders.free();
    },
    destroy() {
      chain?.setGpuOverlays(null);
      layer.destroy();
      shaders.destroy();
    },
  });
}
