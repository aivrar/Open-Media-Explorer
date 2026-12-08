/**
 * The post effects' bookkeeping for the Visualizer tab (moved out of
 * index.js): how the choice is capped, built, planned for the chain, cut,
 * trimmed and changed by hand, and the library's catalog (the helpers
 * below take what they need and return what changes), and createFxFlow:
 * the effects' state and the order of their events (syncFx, applyFx,
 * changeFx), with what it needs of the tab given to it.
 */

import {
  FX_CALM_MAX, FX_COST_UNITS, fxCalmIds, fxCatalog, fxDrawnFor, fxOrder, fxShuffleAllowed,
} from './fx-catalog.js';
import {
  FX_BUDGETS, FX_COST_BUDGET, FX_MAX_ACTIVE, FX_MAX_BY_QUALITY, createFxShuffle,
} from './fx-shuffle.js';
import {
  addFxSwitches, renderFx, renderFxFavourites, showFxSwitches,
} from './fx-panel.js';
import { parseFxFavourite, removeFxFavourite, toggleFxFavourite } from './fx-favourites.js';
import { createFxReroll, fxDensityProfile, normalizeFxDensity } from './fx-density.js';
import { overlayRow } from './overlay-catalog.js';
import { createShuffleTimer, liftMood, seededRandom } from './shuffle.js';
import { CROSSFADE_MS } from './transition.js';
import { VISUALIZER_FX_POOLS, normalizeVisualizerExtras } from '../lib/visualizer-settings.js';

/** The FX shuffle's dwell when it counts bars (s): sooner and later than this
 *  it does not change. */
export const FX_MIN_DWELL_S = 6;
export const FX_MAX_DWELL_S = 90;

/** Most effects in the choice at quality `quality` (choosing a lower one by
 *  hand trims the choice: trimmedFx). */
export function fxMaxFor(quality) {
  return Math.min(FX_MAX_ACTIVE, FX_MAX_BY_QUALITY[quality] ?? FX_MAX_ACTIVE);
}

/** Most effects drawn now: at the quality drawn (`quality`: the step-down's,
 *  as its table rows apply), under the step-down's cap (`cap`). Only what is
 *  drawn is shortened (fxPlanFor). */
export function fxDrawMaxFor(quality, cap) {
  return Math.min(FX_MAX_ACTIVE, FX_MAX_BY_QUALITY[quality] ?? FX_MAX_ACTIVE, cap);
}

/** The shuffle's cost budget at quality `quality`. */
export const fxCostBudgetFor = (quality) => FX_COST_BUDGET[quality] ?? FX_COST_BUDGET.medium;

/** The library's catalog from its chunk (`module`) and the shared palettes
 *  (`palettesModule`): the palettes go to the library (its Palette Map pass)
 *  and to the catalog (the pass's look-up textures), not to the scenes.
 *  { items, byId, calmSet }. */
export function fxLibraryFrom(module, palettesModule) {
  const PsyPalettes = palettesModule?.default?.({})?.PsyPalettes || null;
  const { PostFxLibrary } = module.default(PsyPalettes ? { PsyPalettes } : {});
  const items = fxCatalog(PostFxLibrary, PsyPalettes);
  return { items, byId: new Map(items.map((fx) => [fx.id, fx])), calmSet: fxCalmIds(items) };
}

/** Effects `ids` with values and links from `shuffle` at `intensity`; those
 *  already on in `current` keep theirs (unless `fresh`). At most `most` of
 *  them, the links under the intensity's count (kept ones first). */
export function fxComboFrom(shuffle, items, ids, {
  intensity, current, most, fresh = false,
}) {
  const chosen = fxOrder(items, ids).slice(0, most);
  const previous = !fresh && current?.intensity === intensity ? current : null;
  const combo = shuffle.buildSeeded(chosen, previous?.seed, { intensity });
  const kept = new Set();
  if (previous?.seed) {
    for (const item of combo.fx) {
      const old = previous.fx.find((other) => other.id === item.id);
      if (old) { item.values = old.values; item.links = old.links; kept.add(item.id); }
    }
  }
  let room = FX_BUDGETS[intensity].links;
  const byKept = [...combo.fx].sort((a, b) => Number(kept.has(b.id)) - Number(kept.has(a.id)));
  for (const item of byKept) {
    item.links = item.links.slice(0, Math.max(0, room));
    room -= item.links.length;
  }
  combo.links = combo.fx.flatMap((item) => item.links);
  return combo;
}

/** The mood an effect roll is made for: calm for a breakdown; on a section
 *  change a steady mood leans with the section's lift (structure.js; shuffle.js
 *  liftMood: rising energetic, falling calm); else the mood as measured. */
export function fxRollMood(mood, intent, lift = 0) {
  return intent === 'breakdown' ? 'calm' : liftMood(mood, lift, intent);
}

/** What the shuffle is asked for scene `entry`: a calm scene (scenes.js
 *  fxCalm: its own steps of light are already near the limit) draws no
 *  effect that enlarges them, and at most two; one marked fxNone draws none
 *  (fx-catalog.js fxDrawnFor, applied in syncFx whatever chose them). Never
 *  more than `most` (what is drawn now). `mood`: the one to choose for
 *  ('calm' for a breakdown). */
export function fxRollAsk({
  entry, intensity, mood, intent, rhythm, most, costBudget, costMax, items, calmSet,
}) {
  return {
    intensity,
    mood,
    intent,
    rhythm,
    maxCount: entry?.fxNone ? 0 : (entry?.fxCalm ? Math.min(FX_CALM_MAX, most) : most),
    costBudget,
    costMax,
    allowed: fxShuffleAllowed(entry, items, calmSet),
  };
}

/** Shuffled effects (`chosen`) that scene `entry` would not all draw. (A
 *  fresh calm set suits it better than what is left; on a scene that draws
 *  none they are kept for the next one.) */
export const fxTooLively = (chosen, entry) => chosen.length > 0 && !entry?.fxNone
  && fxDrawnFor(entry, chosen).length !== chosen.length;

/** The passes for the chosen effects (`chosen`: the combo, or null): those
 *  scene `entry` allows, at most `most` of them that have not failed here
 *  (`failed`; the heaviest left out first). { passes, ids, failed, capped }:
 *  `passes` keeps the failed ones too (the chain knows them so), `failed`
 *  those known when planned. */
export function fxPlanFor({
  chosen, failed, entry, byId, most: drawMax,
}) {
  // Failed ones are taken out before the pair rule, so one that failed here
  // never keeps its partner from being drawn; they stay in `passes` (the
  // chain knows them) as the scene would allow them.
  const allowed = chosen ? fxDrawnFor(entry, chosen.ids.filter((id) => !failed.includes(id))) : [];
  const allowedFailed = chosen ? fxDrawnFor(entry, chosen.ids) : [];
  const items = chosen ? chosen.fx.filter((item) => byId?.has(item.id)
    && (failed.includes(item.id) ? allowedFailed.includes(item.id) : allowed.includes(item.id))) : [];
  const usable = items.filter((item) => !failed.includes(item.id));
  const most = Math.max(0, drawMax);
  const keep = usable.length > most
    ? new Set([...usable].sort((a, b) => FX_COST_UNITS[byId.get(a.id).cost] - FX_COST_UNITS[byId.get(b.id).cost]).slice(0, most))
    : new Set(usable);
  const passes = items.filter((item) => keep.has(item) || failed.includes(item.id)).map((item) => ({ ...item, fx: byId.get(item.id) }));
  return {
    passes,
    ids: passes.map((pass) => pass.id).join('+'),
    failed,
    capped: usable.filter((item) => !keep.has(item)).map((item) => item.id),
  };
}

/** How many of the passes `ids` ('a+b') count toward the cap: those that
 *  have not failed here (`failed`; still linking ones count: they are on
 *  their way). */
export function fxCountOf(ids, failed) {
  return ids ? ids.split('+').filter((id) => !failed.includes(id)).length : 0;
}

/** A set the shuffle made (`combo`) less the ones the step-down's cap left
 *  out (`capped`), so the panel ticks what is on the screen; null when none
 *  is left. */
export function fxWithoutCapped(combo, capped) {
  const keep = combo.fx.filter((item) => !capped.includes(item.id));
  return keep.length
    ? { ...combo, ids: keep.map((item) => item.id), fx: keep, links: keep.flatMap((item) => item.links || []) }
    : null;
}

/** The effects of `combo` this build has (`byId`; none when effects are off
 *  or there is no combo). */
export function knownFxOf(combo, on, byId) { return combo && on ? combo.fx.filter((item) => byId.has(item.id)) : []; }

/** `combo` as made: only the effects this build has (`known`: knownFxOf);
 *  null when none. */
export function fxMadeFrom(combo, known) {
  return known.length ? { ...combo, ids: known.map((item) => item.id), fx: known } : null;
}

/** Fewer effects allowed in the choice (`chosen`, ids): the `most` lightest,
 *  the heaviest going first; null when they all fit. */
export function trimmedFx(chosen, most, byId) {
  if (chosen.length <= most) return null;
  return [...chosen]
    .sort((a, b) => FX_COST_UNITS[byId.get(a).cost] - FX_COST_UNITS[byId.get(b).cost])
    .slice(0, most);
}

/** The choice (`chosen`, ids) with effect `id` switched on or off by hand;
 *  null when it cannot be switched on (`most` are on). From the choice as it
 *  stands (a change still waiting included), not from what is drawn: ticks
 *  made in quick succession all count. An effect that failed here
 *  (`failed`) leaves the choice with the next tick (it held no slot; its box
 *  cannot be un-ticked). */
export function toggledFx(chosen, id, on, { failed, most }) {
  const ids = chosen.filter((other) => other !== id && !failed.includes(other));
  if (on) {
    if (ids.length >= most) return null;
    ids.push(id);
  }
  return ids;
}

/**
 * The effects' state and events for the tab (moved out of index.js). The
 * settings start from `extras` (lib/visualizer-settings.js); `panel` is
 * fx-panel.js buildFxPanel's. Everything else of the tab comes through
 * `deps`, read when it is needed (getters for what the tab makes later or
 * changes): chain(), current() (the scene drawn), quality(),
 * tableQuality(), stepDownFx(), destroyed(), driftOn(), started(), lost(),
 * mood(), bridge(), renderer(), overlayDrawn(), pendingChanges(),
 * shownShuffleFavourite(), overlaysOn(), overlayShuffleOn(), changeTimer(),
 * structure(), transition(), bars() (drift.js's bar count: Wild's re-roll;
 * without it the music's beats / 4); and summarize, entryOf, loadFxLibrary,
 * loadPalettes, random, clock, listen, saveSettings, shuffleCostMax,
 * redrawUnderCaps, showStar, redrawIfHeld, guardedChange, favouritesOnly,
 * tryChange, rollOverlays and applyOverlays. Returns the functions the tab
 * calls, `state` (s below), `timer`, `stats` and `handlers` (the panel's,
 * for fx-panel.js wireFxPanel).
 */
export function createFxFlow(extras, panel, deps) {
  const { saveSettings } = deps;
  const s = {
    on: extras.visualizerFx,
    shuffleOn: extras.visualizerFxShuffle,
    intensity: extras.visualizerFxIntensity,
    timing: extras.visualizerFxTiming,
    flash: extras.visualizerFxFlash,
    set: extras.visualizerFxSet,
    favourites: extras.visualizerFxFavourites,
    pool: extras.visualizerFxPool,
    density: normalizeFxDensity(extras.visualizerFxDensity), // fx-density.js
    items: null, // the catalog, once the library has loaded
    byId: new Map(),
    shuffle: null,
    loading: null,
    failed: false,
    combo: null, // the combination made now (shuffle, by hand, favourite)
    // The effects chosen: the latest choice, made or still waiting for the
    // picture (a change waits for the flash budget or a fade in progress).
    // The panel's ticks show it, and every choice by hand starts from it;
    // what is drawn may lag behind it, never rewrite it.
    // One rule orders the choices: the latest made wins. A change waiting is
    // replaced by a later one (changeFx), and dropped when one is made at once
    // (applyFx: a scene's own effects), so it never overwrites a newer one.
    // The bar timer waits while a change waits (fxStep).
    chosen: [],
    // The choice came from the shuffle (rollFx's mark): kept when a lower
    // quality trims it (trimFx), so the step-down may still cut it.
    chosenShuffled: false,
    drawn: [], // its ids drawn now: the scene allows them (fxDrawnFor) and their programs are ready
    failedIds: [], // its ids whose programs failed
    // What syncFx last gave the chain: the pass ids, how many of them count
    // (not failed), and the chosen ones the step-down's cap left out (kept in
    // the choice and in a favourite of it; drawn again when the cap goes).
    passIds: '',
    drawnCount: 0,
    capped: [],
    scene: null, // the scene the effects were last chosen for
    calmSet: null, // the effects a calm scene may get (scenes.js fxCalm)
  };
  const timer = createShuffleTimer({
    bars: s.timing === 'scene' ? 8 : s.timing, minDwell: FX_MIN_DWELL_S, maxDwell: FX_MAX_DWELL_S,
    leadS: CROSSFADE_MS / 2000,
  });
  // Wild: a fresh set every reRollBars bars (fx-density.js).
  const reroll = createFxReroll();
  let pendingCombo = null;
  let pendingAutomatic = false;
  const stats = {
    changes: 0, waitedBudget: 0, byHand: 0, trimmed: 0, favourites: 0, rerolls: 0, newSettings: 0, deferredBuild: 0,
    /** Effect programs held now: the chain's, up to FX_PROGRAM_CACHE others, and any linking. */
    get programs() { const chain = deps.chain(); return chain ? chain.stats.programs : 0; },
    get linking() { const chain = deps.chain(); return chain ? chain.linking : 0; },
  };

  function fxMaxNow() { return fxMaxFor(deps.quality()); }
  function fxDrawMax() { return fxDrawMaxFor(deps.tableQuality(), deps.stepDownFx()); }
  const fxReady = () => Boolean(s.shuffle && deps.chain());

  /** The effects' settings as the panel shows them. */
  function showFxChoice() {
    showFxSwitches(panel, {
      on: s.on, shuffle: s.shuffleOn, timing: s.timing, intensity: s.intensity, flash: s.flash, density: s.density,
    });
    showFxFavourites();
    deps.summarize('fx', s.on ? 'On' : 'Off');
  }
  /** The saved sets' star, pool and chips (fx-panel.js renderFxFavourites). */
  function showFxFavourites() {
    renderFxFavourites(panel, {
      on: s.on, chosen: s.chosen, shown: s.drawn.length ? s.combo?.ids : [],
      favourites: s.favourites, pool: s.pool, ready: fxReady(), byId: s.byId,
      canRoll: !s.shuffle || !deps.entryOf(deps.current())?.fxNone,
    });
  }
  /** What is on now: the line and the list's switches (fx-panel.js renderFx). */
  function showFx() {
    renderFx(panel, {
      on: s.on,
      chosen: s.chosen,
      drawn: s.drawn,
      failed: s.failedIds,
      items: s.items,
      byId: s.byId,
      loadFailed: s.failed,
      loading: Boolean(s.loading),
      entry: deps.entryOf(deps.current()),
      most: fxMaxNow(),
      capped: s.capped,
    });
    showFxFavourites();
  }

  /** The library's chunk, loaded once (the first time effects are on). */
  function ensureFx() {
    if (s.shuffle || s.loading || !deps.chain() || s.failed) return s.loading;
    s.loading = Promise.resolve()
      .then(() => Promise.all([deps.loadFxLibrary(), deps.loadPalettes()]))
      .then(([module, palettesModule]) => {
        s.loading = null;
        if (deps.destroyed()) return;
        ({ items: s.items, byId: s.byId, calmSet: s.calmSet } = fxLibraryFrom(module, palettesModule));
        s.shuffle = createFxShuffle({ catalog: s.items, random: deps.random || seededRandom(Math.floor(deps.clock() * 1000) ^ 0xf00d) });
        s.shuffle.setSwellLinks(deps.driftOn());
        addFxSwitches(panel, s.items, deps.listen, (id, checked) => toggleFx(id, checked));
        if (s.on && deps.started()) startFx();
        showFx();
      })
      .catch((error) => {
        s.loading = null;
        s.failed = true;
        console.error('visualizer: effects failed to load:', error);
        showFx();
      });
    showFx();
    return s.loading;
  }

  /** Effects `ids` with values and links; those already on keep theirs
   *  (unless `fresh`). At most fxMaxNow() of them (fxComboFrom). */
  function comboFor(ids, { fresh = false } = {}) {
    return fxComboFrom(s.shuffle, s.items, ids, {
      intensity: s.intensity, current: deps.pendingChanges().has('fx') ? pendingCombo : s.combo, most: fxMaxNow(), fresh,
    });
  }
  /** The shuffle chooses within what the scene allows (fxRollAsk: calm
   *  scenes, fxNone). */
  function rollFx(intent = null) {
    const entry = deps.entryOf(s.scene || deps.current());
    // Never more than is drawn now: the calm rule and the step-down's cap
    // (fxDrawMax). Marked as the shuffle's: it may be cut to what is drawn
    // (syncFx), a set chosen by hand or a favourite never is.
    const most = Math.min(fxMaxNow(), fxDrawMax());
    const mood = deps.mood();
    // A scene's own saved look comes first: the pool only counts where the
    // scene shuffle is not showing saved looks (favouritesOnly).
    const pooled = s.pool === 'favourites' && !deps.favouritesOnly() ? { pool: s.pool, favourites: s.favourites } : {};
    const combo = s.shuffle.next({ ...fxRollAsk({
      entry,
      intensity: s.intensity,
      mood: fxRollMood(mood.mood, intent, intent === 'section' ? deps.bridge()?.structure?.state?.lift : 0),
      intent,
      rhythm: mood.reading.rhythm,
      most,
      costBudget: fxCostBudgetFor(deps.tableQuality()),
      costMax: deps.shuffleCostMax(),
      items: s.items,
      calmSet: s.calmSet,
    }), density: s.density, ...pooled });
    return { ...combo, shuffled: true };
  }
  /** Shuffled effects that scene `id` would not all draw (fxTooLively).
   *  Judged on the latest choice (s.chosen: a change still waiting
   *  included), not on what is drawn now. */
  const tooLivelyFor = (id) => fxTooLively(s.chosen, deps.entryOf(id));
  /** The pulse budget's share for the beat clock: the scene shows it, or an
   *  effect fires on it (fx-chain.js usesClock). */
  function updateClockShown() {
    const bridge = deps.bridge();
    bridge?.setClockShown(Boolean(deps.renderer()?.readsBeatClock));
    bridge?.setTriggersOn(Boolean(deps.chain()?.usesClock) || deps.overlayDrawn().some((item) => overlayRow(item.id)?.flash === 'trigger'));
  }
  /** What the chain draws now (ready programs only), and what failed. */
  function readDrawn() {
    const chain = deps.chain();
    s.drawn = chain ? chain.drawnIds : [];
    s.failedIds = chain ? chain.failedIds : [];
    updateClockShown();
  }
  /** A link finished or failed after the effects were set. */
  function fxDrawnChanged() {
    if (deps.chain()) {
      // One that failed while linking left the chain at once (that needs no
      // guard) and holds no slot: counted afresh on every link done or
      // failed. One the cap held back taking its place is a new change of
      // picture: through the transition (redrawUnderCaps).
      s.drawnCount = fxCountNow(s.passIds);
      deps.redrawUnderCaps();
    }
    readDrawn();
    showFx();
    deps.showStar();
    if (!deps.lost()) deps.redrawIfHeld();
  }
  /** The passes for the chosen effects as the scene drawn now allows them,
   *  under fxDrawMax() (fxPlanFor). */
  function fxPlan() {
    const chain = deps.chain();
    return fxPlanFor({
      chosen: s.on && s.combo ? s.combo : null,
      failed: chain ? chain.failedIds : [],
      entry: deps.entryOf(deps.current()),
      byId: s.byId,
      most: fxDrawMax(),
    });
  }
  /** How many of the passes `ids` ('a+b') count toward the cap (fxCountOf). */
  function fxCountNow(ids) { const chain = deps.chain(); return fxCountOf(ids, chain ? chain.failedIds : []); }
  /** The chain draws the chosen effects the scene drawn now allows, under
   *  the caps (fxPlan). The one place passes are set: nothing reaches the
   *  picture past fxDrawnFor. */
  function syncFx() {
    const chain = deps.chain();
    if (!chain) return;
    let plan = fxPlan();
    chain.setPasses(plan.passes);
    // One kept that turned out to have failed here (known only once asked
    // for) holds no slot: planned again until no kept one newly failed. Each
    // round learns at least one failure, so at most one round per effect.
    const newlyFailed = () => plan.passes.some((pass) => !plan.failed.includes(pass.id) && chain.failedIds.includes(pass.id));
    for (let round = 0; round < plan.passes.length + plan.capped.length && newlyFailed(); round += 1) {
      plan = fxPlan();
      chain.setPasses(plan.passes);
    }
    s.passIds = plan.ids;
    s.drawnCount = fxCountNow(s.passIds);
    s.capped = plan.capped;
    if (s.combo?.shuffled && s.capped.length) cutShuffledFx();
    readDrawn();
  }
  /** A set the shuffle made (rollFx) that the step-down's cap shortens is
   *  cut to what is drawn, so the panel ticks what is on the screen: the
   *  ones left out go from it (the drawn passes stay as they are). A set
   *  chosen by hand or a favourite is never cut (it comes back whole where
   *  the cap goes). A change still waiting stays the latest choice. */
  function cutShuffledFx() {
    s.combo = fxWithoutCapped(s.combo, s.capped);
    s.capped = [];
    stats.trimmed += 1;
    // What is shown is the cut set: the shuffle's history says so.
    s.shuffle?.cut(s.combo || { ids: [] });
    if (!deps.pendingChanges().has('fx')) s.chosen = s.combo ? s.combo.ids.slice() : [];
  }
  /** The ids of `combo` this build has (none when effects are off). */
  function knownFx(combo) { return knownFxOf(combo, s.on, s.byId); }
  /** Make `combo` (null: none) now; drawn from the next frame, as the scene
   *  allows. A change still waiting is dropped: this one is the latest. */
  function applyFx(combo) {
    if (!deps.chain()) return;
    deps.pendingChanges().delete('fx');
    pendingCombo = null;
    pendingAutomatic = false;
    s.combo = fxMadeFrom(combo, knownFx(combo));
    s.chosen = s.combo ? s.combo.ids.slice() : [];
    s.chosenShuffled = Boolean(s.combo?.shuffled);
    if (combo) s.shuffle?.shown(s.combo || { ids: [] });
    syncFx();
    stats.changes += 1;
    showFx();
    deps.showStar();
    deps.redrawIfHeld();
  }
  /** A change of effects to `combo` (null: none), through the transition
   *  (charged to the flash budget; the latest asked for wins). It is the
   *  choice from now on (s.chosen, the panel's ticks), made or not yet. */
  function queueFx(combo, automatic = false) {
    pendingCombo = combo;
    pendingAutomatic = automatic;
    s.chosen = knownFx(combo).map((item) => item.id);
    s.chosenShuffled = Boolean(combo?.shuffled);
    showFx();
    // Marked for Hold (index.js): an automatic change still waiting goes.
    return Object.assign(() => { if (fxReady()) applyFx(s.on ? combo : null); }, { automatic: Boolean(automatic) });
  }
  function changeFx(combo, automatic = false) {
    deps.guardedChange(queueFx(combo, automatic), 'fx');
  }
  function cancelAutomaticFx() {
    if (!pendingAutomatic || !deps.pendingChanges().delete('fx')) return;
    pendingCombo = null;
    pendingAutomatic = false;
    s.chosen = s.combo?.ids.slice() || [];
    s.chosenShuffled = Boolean(s.combo?.shuffled);
    showFx();
  }
  /** Effects for the start: the shuffle's, or the ones chosen by hand. */
  function startFx() {
    if (!fxReady() || !s.on) return;
    timer.restart();
    s.scene = deps.current() || null;
    if (deps.favouritesOnly()) {
      const favourite = deps.shownShuffleFavourite();
      if (favourite?.scene === s.scene) changeFx(comboFor(favourite.fx, { fresh: true }));
      else changeFx(comboFor(s.set, { fresh: true }));
    } else if (s.shuffleOn && !deps.entryOf(s.scene)?.fxNone) newFx(true);
    else changeFx(comboFor(s.set, { fresh: true }));
  }
  /** "New effects now", and the bar timer's change. `intent`: the roll's
   *  ('drop': the Conductor's drop picks lively ones). */
  function newFx(automatic = false, intent = null) {
    if (!fxReady() || !s.on || deps.entryOf(deps.current())?.fxNone) return false;
    timer.restart();
    changeFx(rollFx(intent || null), automatic);
    return true;
  }
  /** Queue both layers before asking the transition for a single charge. */
  function changeSectionEffects(withOverlays) {
    if (deps.favouritesOnly()) return;
    let changed = false;
    if (s.on && s.shuffleOn && fxReady() && !deps.entryOf(deps.current())?.fxNone
      && (!deps.pendingChanges().has('fx') || pendingAutomatic)) {
      const combo = rollFx(withOverlays ? 'section' : 'breakdown');
      deps.pendingChanges().set('fx', queueFx(combo, true));
      timer.restart();
      changed = true;
    }
    if (withOverlays && deps.overlaysOn() && deps.overlayShuffleOn()
      && (!deps.pendingChanges().has('overlay') || deps.pendingChanges().get('overlay')?.automatic)) {
      const combo = deps.rollOverlays('section');
      deps.pendingChanges().set('overlay', Object.assign(() => deps.applyOverlays(combo), { automatic: true }));
      changed = true;
    }
    if (changed && !deps.changeTimer()) deps.tryChange();
  }
  /** Apply scene-timed effects under the scene's own transition. */
  function fxForScene(id, intent) {
    if (!fxReady() || !s.on || (id === s.scene && !intent)) return;
    s.scene = id;
    if (s.shuffleOn && !deps.entryOf(id)?.fxNone && (intent || s.timing === 'scene' || tooLivelyFor(id))) {
      timer.restart();
      applyFx(rollFx(intent));
    }
  }
  /** One frame of sound: Wild's re-roll every reRollBars bars (whatever the
   *  timing), then the bar timer (it rests with no sound: not stepped).
   *  During a build-up (deps.deferRolls(): armed, for a while at most) both
   *  wait for the drop: Wild counts afresh after it, the bar timer is due
   *  once the build is over. */
  function fxStep(nowSec, music) {
    const rolling = s.on && s.shuffleOn && fxReady() && deps.started() && !deps.lost()
      && !deps.favouritesOnly() && !deps.entryOf(deps.current())?.fxNone;
    const building = Boolean(deps.deferRolls?.());
    timer.defer(building);
    if (building) stats.deferredBuild += 1;
    const bars = deps.bars ? deps.bars() : Number(music?.beats) / 4;
    if (reroll.step(bars, rolling && !building, fxDensityProfile(s.density).reRollBars) && !deps.pendingChanges().has('fx')) {
      stats.rerolls += 1;
      newFx(true);
      return;
    }
    if (!rolling || s.timing === 'scene') return;
    const due = deps.structure() ? timer.step(nowSec, music.beats, music.confidence, music)
      : timer.step(nowSec, music.beats, music.confidence);
    if (!due || deps.transition().busy || deps.pendingChanges().has('fx')) return;
    if (!deps.bridge().limiter.room(nowSec)) { stats.waitedBudget += 1; return; }
    newFx(true);
  }
  /** Fewer effects allowed in the choice (a lower quality chosen by hand):
   *  the heaviest go first. (The step-down only shortens what is drawn.) */
  function trimFx() {
    if (!s.chosen.length || !fxReady()) return;
    const keep = trimmedFx(s.chosen, fxMaxNow(), s.byId);
    if (!keep) return;
    stats.trimmed += 1;
    // A shuffled set stays the shuffle's (the step-down may cut it); one
    // chosen by hand or a favourite stays unmarked.
    const combo = comboFor(keep);
    changeFx(s.chosenShuffled ? { ...combo, shuffled: true } : combo);
  }
  /** One effect switched on or off by hand (remembered as the hand set). */
  function toggleFx(id, on) {
    if (!fxReady() || !s.on) { showFx(); return; }
    // From the choice as it stands (toggledFx).
    const ids = toggledFx(s.chosen, id, on, { failed: s.failedIds, most: fxMaxNow() });
    if (!ids) { showFx(); return; }
    s.set = fxOrder(s.items, ids);
    stats.byHand += 1;
    changeFx(comboFor(s.set));
    saveSettings?.({ visualizerFxSet: s.set });
  }
  function setFxOn(on, { save = true } = {}) {
    if (on === s.on) return;
    s.on = on;
    reroll.reset();
    showFxChoice();
    if (on) {
      if (fxReady()) { if (deps.started()) startFx(); } else if (deps.started()) ensureFx();
    } else {
      s.scene = null;
      if (deps.chain()?.count || s.chosen.length) changeFx(null);
      else if (s.combo || deps.pendingChanges().has('fx')) applyFx(null);
    }
    showFx();
    if (save) saveSettings?.({ visualizerFx: s.on });
  }

  /** The effects chosen starred, or taken off: saved with the combination's
   *  seed, so a recall draws the same values again. */
  function starFx() {
    if (!s.on || !s.drawn.length || !s.combo?.ids.length) return;
    s.favourites = toggleFxFavourite(s.favourites, { ids: s.combo.ids, seed: s.combo.seed ?? null }).list;
    showFxFavourites();
    saveSettings?.({ visualizerFxFavourites: s.favourites });
  }
  /** Saved set `entry` shown: the effects this build has, with their seed's
   *  values at the Strength set now (never the Strength it was saved at). */
  function applyFavourite(entry) {
    const parsed = parseFxFavourite(entry);
    if (!parsed || !fxReady() || !s.on) return;
    const ids = fxOrder(s.items, parsed.ids).slice(0, fxMaxNow());
    if (!ids.length) return;
    const combo = s.shuffle.buildSeeded(ids, parsed.seed, { strength: s.intensity });
    s.set = combo.ids.slice();
    stats.byHand += 1;
    timer.restart();
    changeFx({ ...combo, favourite: entry });
    saveSettings?.({ visualizerFxSet: s.set });
  }

  /** "Same effects, new settings": exactly the effects chosen now, with a
   *  brand-new seed (fx-shuffle.js rerollValues): fresh values and links.
   *  A shuffled set stays the shuffle's; nothing with no effects chosen. */
  function rerollFxSettings() {
    if (!fxReady() || !s.on || !s.chosen.length) return;
    const current = deps.pendingChanges().has('fx') ? pendingCombo : s.combo;
    const combo = s.shuffle.rerollValues(s.chosen, {
      strength: s.intensity, density: s.density, avoidSeed: current?.seed ?? null,
    });
    if (!combo.ids.length) return;
    stats.newSettings += 1;
    changeFx(s.chosenShuffled ? { ...combo, shuffled: true } : combo);
  }
  /** Normal <-> Wild: saved, and a fresh set at once while the shuffle is on. */
  function setFxDensity(value) {
    const density = normalizeFxDensity(value);
    if (density === s.density) return;
    s.density = density;
    reroll.reset();
    showFxChoice();
    saveSettings?.({ visualizerFxDensity: s.density });
    if (s.on && s.shuffleOn && fxReady() && !deps.favouritesOnly()) newFx(true);
  }

  /** Follow settings loaded elsewhere without writing them back. */
  function applySettings(more) {
    if (more.visualizerFxShuffle !== s.shuffleOn) {
      s.shuffleOn = more.visualizerFxShuffle;
      if (!s.shuffleOn) cancelAutomaticFx();
      timer.restart();
      reroll.reset();
    }
    if (more.visualizerFxTiming !== s.timing) {
      s.timing = more.visualizerFxTiming;
      if (s.timing !== 'scene') timer.setBars(s.timing);
      timer.restart();
    }
    const intensityChanged = more.visualizerFxIntensity !== s.intensity;
    if (intensityChanged) s.intensity = more.visualizerFxIntensity;
    s.flash = more.visualizerFxFlash;
    s.favourites = more.visualizerFxFavourites;
    s.pool = more.visualizerFxPool;
    const nextDensity = normalizeFxDensity(more.visualizerFxDensity);
    const densityChanged = nextDensity !== s.density;
    if (densityChanged) {
      s.density = nextDensity;
      reroll.reset();
    }
    const setChanged = JSON.stringify(more.visualizerFxSet) !== JSON.stringify(s.set);
    if (setChanged) s.set = more.visualizerFxSet;
    const onChanged = more.visualizerFx !== s.on;
    if (onChanged) setFxOn(more.visualizerFx, { save: false });
    showFxChoice();
    if (!onChanged && s.on && fxReady()) {
      if (setChanged) {
        changeFx(comboFor(s.set, { fresh: intensityChanged }));
      } else if (intensityChanged) {
        if (s.shuffleOn && !deps.entryOf(deps.current())?.fxNone) newFx(true);
        else changeFx(comboFor(s.chosen, { fresh: true }));
      } else if (densityChanged && s.shuffleOn && !deps.favouritesOnly()) {
        newFx(true);
      }
      if (setChanged || intensityChanged || densityChanged) deps.redrawIfHeld();
    }
  }

  /** The panel's switches (fx-panel.js wireFxPanel). */
  const handlers = {
    master: (on) => setFxOn(on),
    shuffle: (on) => {
      s.shuffleOn = on;
      timer.restart();
      reroll.reset();
      if (!on) cancelAutomaticFx();
      if (on && s.on && fxReady() && !s.chosen.length) newFx(true);
      showFxChoice();
      saveSettings?.({ visualizerFxShuffle: s.shuffleOn });
    },
    now: () => newFx(),
    density: (value) => setFxDensity(value),
    reroll: () => rerollFxSettings(),
    timing: (value) => {
      s.timing = normalizeVisualizerExtras({ visualizerFxTiming: value }).visualizerFxTiming;
      if (s.timing !== 'scene') timer.setBars(s.timing);
      timer.restart();
      saveSettings?.({ visualizerFxTiming: s.timing });
    },
    intensity: (value) => {
      s.intensity = normalizeVisualizerExtras({ visualizerFxIntensity: value }).visualizerFxIntensity;
      // The budget changed: new effects now (or the hand set drawn again).
      if (s.on && fxReady()) {
        if (s.shuffleOn && !deps.entryOf(deps.current())?.fxNone) newFx(true);
        else changeFx(comboFor(s.chosen, { fresh: true }));
      }
      saveSettings?.({ visualizerFxIntensity: s.intensity });
    },
    flash: (on) => {
      s.flash = on;
      saveSettings?.({ visualizerFxFlash: s.flash });
    },
    star: () => starFx(),
    pool: (id) => {
      if (!VISUALIZER_FX_POOLS.includes(id) || id === s.pool) return;
      s.pool = id;
      saveSettings?.({ visualizerFxPool: s.pool });
      showFxFavourites();
      if (s.on && s.shuffleOn && fxReady() && !deps.favouritesOnly()) newFx(true);
    },
    applyFavourite: (entry) => applyFavourite(entry),
    removeFavourite: (entry) => {
      s.favourites = removeFxFavourite(s.favourites, entry);
      saveSettings?.({ visualizerFxFavourites: s.favourites });
      showFxFavourites();
    },
  };

  return {
    state: s,
    timer,
    stats,
    handlers,
    fxMaxNow,
    fxReady,
    showFxChoice,
    showFx,
    ensureFx,
    comboFor,
    rollFx,
    updateClockShown,
    fxDrawnChanged,
    fxPlan,
    syncFx,
    cutShuffledFx,
    applyFx,
    changeFx,
    startFx,
    newFx,
    changeSectionEffects,
    fxForScene,
    fxStep,
    trimFx,
    setFxOn,
    rerollFxSettings,
    setFxDensity,
    applySettings,
    queueFx,
    cancelAutomaticFx,
  };
}
