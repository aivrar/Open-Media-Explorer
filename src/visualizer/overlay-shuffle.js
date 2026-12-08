/**
 * Overlay shuffle: which overlays are on (overlay-catalog.js), with which
 * settings, and how one of them is blended in. Seedable, like the scene and
 * FX shuffles (shuffle.js, fx-shuffle.js), and with their rules:
 *
 *   Values      every setting the table names is drawn uniformly from its
 *               range (or one of its picks); the rest keep their default.
 *   Repeats     no overlay of the set showing comes back in the next one; no
 *               set comes back within the last OVERLAY_RECENT_SETS; overlays
 *               used in the last few sets count less.
 *   Cost        the set's cost units (plus OVERLAY_BLEND_COST for a blend-in)
 *               stay under the quality's budget, and no overlay heavier than
 *               the scene shuffle's cost filter is picked.
 *   Blend-ins   now and then (OVERLAY_BLEND_CHANCE) one overlay of the set is
 *               blended in: a mode it allows, perhaps under the effects,
 *               perhaps masked by the scene or tinted from it, perhaps
 *               bending it (only when `bend` is allowed). On a calm scene
 *               (scenes.js fxCalm) no lively blend, mask or bending; on one
 *               marked fxNone none at all (overlaysDrawnFor applies the same).
 *   By hand     Lightning is never picked (overlay-catalog.js shuffle: false).
 *   Mood        an overlay with `moods` is picked only while the mood
 *               (mood.js) is one of them (Strobe: energetic), or on a drop
 *               when it is an energetic one (a drop out of a calm
 *               breakdown is the music at its liveliest); one picked
 *               stays until the next roll when the mood changes.
 *   Tags        the mood's tag (calm: calm, energetic or a drop: lively)
 *               weighs the canvas and the GPU overlays alike
 *               (OVERLAY_MOOD_WEIGHT); a section pick leans with the
 *               section's lift (shuffle.js liftMood: rising livelier,
 *               falling calmer).
 *   Density     context.density ('normal' | 'wild', overlay-density.js) sets
 *               how many overlays, how often none, and the blend-in odds.
 *   Roles       after the first, an overlay whose role (overlay-catalog.js
 *               OVERLAY_ROLES) the set already has counts
 *               OVERLAY_ROLE_REPEAT_FACTOR as much: a field, a motif and a
 *               frame or light, not three mandalas.
 *   Shared sync the trigger overlays of one set (two or more with a sync
 *               setting) all fire on one pick they all allow, so they flash
 *               together on one charge instead of taking turns.
 *   Seeds       a set's settings (and its shared sync) are drawn from its
 *               own seed (combo.seed, overlay-favourites.js), the seed from a
 *               generator of its own (`seedRandom`): buildSeeded(list, seed)
 *               gives the same settings again, and the picks above stay the
 *               shared `random`'s alone.
 *   Saved sets  context.pool 'favourites' with saved sets
 *               (context.favourites, overlay-favourites.js) shuffles whole
 *               saved sets, none of the last few again, each with its own
 *               seed's settings; with none saved, every overlay as before.
 *   GPU         with context.gpu (the tab can draw them: fx-chain.js), GPU
 *               shader overlays (overlay-catalog.js isGpuOverlay) join the
 *               set after the canvas ones (so those are drawn as before):
 *               Normal one to three in all with at most one of them, Wild one
 *               or two on top of its canvas ones; at most OVERLAY_GPU_MAX of
 *               the quality (context.quality), within their own cost budget
 *               (OVERLAY_GPU_COST_BUDGET), each with a soft blend of its own.
 *               Without context.gpu none is ever picked.
 */

import {
  OVERLAY_BLEND_COST, OVERLAY_COMBINED_MAX, OVERLAY_COSTS, OVERLAY_COST_UNITS, OVERLAY_GPU_COST_BUDGET, OVERLAY_GPU_MAX,
  OVERLAY_IDS, OVERLAY_LIVELY_BLENDS, OVERLAY_MAX, OVERLAY_MAX_BY_QUALITY,
  PLAIN_BLEND, isBlendIn, isGpuOverlay, overlayOrder, overlayRow, overlaysDrawnFor, overlaysKey, readOverlayToken,
} from './overlay-catalog.js';
import { OVERLAY_DENSITY_PROFILES, overlayCountFor, overlayDensityProfile } from './overlay-density.js';
import {
  OVERLAY_FAVOURITE_RECENT, generateOverlaySeed, parseOverlayFavourite, pickOverlayFavourite, seedToNumber,
} from './overlay-favourites.js';
import { characterWeight, liftMood, moodTag, seededRandom } from './shuffle.js';

export const OVERLAY_MOOD_WEIGHT = 2.5;
export const OVERLAY_RECENT_SETS = 6;
export const OVERLAY_RECENT_FACTOR = 0.3;
/** An overlay whose role the set already has counts this much. */
export const OVERLAY_ROLE_REPEAT_FACTOR = 0.1;

/** Overlay row `row` may be picked for `context` by its `moods` (none: any
 *  mood): the mood now is one of them, or a drop asks and it is energetic. */
export function overlayMoodAllowed(row, context = {}) {
  if (!row?.moods) return true;
  if (row.moods.includes(context.mood)) return true;
  return context.intent === 'drop' && row.moods.includes('energetic');
}

/** The tag the odds favor for `context`: lively on a drop, else the mood's
 *  (a section pick's leaned by its lift); null for none. */
export function overlayMoodTag(context = {}) {
  if (context.intent === 'drop') return 'lively';
  return moodTag(liftMood(context.mood, context.lift, context.intent));
}
const NORMAL = OVERLAY_DENSITY_PROFILES.normal;
/** Normal's chances (overlay-density.js): a set with nothing in it (never
 *  twice running), one overlay of a set blended in, and each part of it. */
export const OVERLAY_NONE_CHANCE = NORMAL.noneChance;
export const OVERLAY_BLEND_CHANCE = NORMAL.blendChance;
export const OVERLAY_UNDER_CHANCE = NORMAL.underChance;
export const OVERLAY_MASK_CHANCE = NORMAL.maskChance;
export const OVERLAY_TINT_CHANCE = NORMAL.tintChance;
export const OVERLAY_BEND_CHANCE = NORMAL.bendChance;

/** Overlay `id`'s sync setting (a `sync` or `*_sync` range), when it fires
 *  on hits; else null. */
export function overlaySyncParam(id) {
  const row = overlayRow(id);
  if (!row || row.flash !== 'trigger') return null;
  return Object.keys(row.ranges || {}).find((name) => /(^|_)sync$/.test(name)) || null;
}

/** The trigger overlays of `items` ([{ id, values }]) given one sync pick
 *  they all allow (in place). True when they share one now. */
export function shareSync(items, random) {
  const synced = [];
  let common = null;
  for (const item of items) {
    const name = overlaySyncParam(item.id);
    if (!name) continue;
    const spec = overlayRow(item.id).ranges[name];
    const picks = Array.isArray(spec?.pick) ? spec.pick : (typeof spec === 'number' ? [spec] : []);
    common = common ? common.filter((value) => picks.includes(value)) : picks.slice();
    synced.push([item, name]);
  }
  if (synced.length < 2 || !common.length) return false;
  const value = common[Math.floor(random() * common.length)];
  for (const [item, name] of synced) item.values[name] = value;
  return true;
}

/** Settings drawn for overlay `id` from its ranges. */
export function overlayValues(id, random) {
  const row = overlayRow(id);
  const values = {};
  if (!row) return values;
  for (const [name, spec] of Object.entries(row.ranges || {})) {
    if (typeof spec === 'number') values[name] = spec;
    else if (Array.isArray(spec)) {
      const [lo, hi, kind] = spec;
      values[name] = kind === 'int' ? lo + Math.floor(random() * (hi - lo + 1)) : lo + random() * (hi - lo);
    } else if (spec && Array.isArray(spec.pick)) {
      values[name] = spec.pick[Math.floor(random() * spec.pick.length)];
    }
  }
  return values;
}

/** The blend modes overlay `id` may take on scene `entry`. */
export function overlayModesFor(id, entry) {
  const row = overlayRow(id);
  if (!row || entry?.fxNone || (entry?.fxCalm && row.calmPlain)) return ['add'];
  return row.blends.filter((mode) => !(entry?.fxCalm && OVERLAY_LIVELY_BLENDS.has(mode)));
}

/**
 * @param {object} options
 * @param {() => number} [options.random]
 * @param {() => number} [options.seedRandom] the seeds' own generator
 */
export function createOverlayShuffle({
  random = seededRandom(Date.now()), seedRandom = seededRandom((Date.now() ^ 0x5eed0ae1) >>> 0),
} = {}) {
  const recentSets = [];
  const recentIds = [];
  const recentFavourites = []; // saved sets shuffled to, oldest first
  let last = null;
  let lastKeyed = false; // recentSets ends with the key of the set showing
  const stats = {
    rolls: 0, retries: 0, empty: 0, blended: 0, sharedSync: 0, favourites: 0, gpu: 0,
  };

  function pickWeighted(pool) {
    let total = 0;
    for (const [, weight] of pool) total += weight;
    let roll = random() * total;
    for (const [value, weight] of pool) {
      roll -= weight;
      if (roll < 0) return value;
    }
    return pool[pool.length - 1][0];
  }

  /** A blend-in for one of `ids`, or none (the odds of `profile`). */
  function pickBlend(ids, context, profile) {
    const entry = context.entry || null;
    if (!context.blendIns || entry?.fxNone || random() >= profile.blendChance) return null;
    const able = ids.filter((id) => overlayModesFor(id, entry).length > 1 || (overlayRow(id).under && !(entry?.fxCalm && overlayRow(id).calmPlain)));
    if (!able.length) return null;
    const id = able[Math.floor(random() * able.length)];
    const row = overlayRow(id);
    const modes = overlayModesFor(id, entry);
    const blend = {
      ...PLAIN_BLEND,
      mode: modes[Math.floor(random() * modes.length)],
      under: row.under && random() < profile.underChance,
    };
    if (!entry?.fxCalm) {
      if (random() < profile.maskChance) blend.mask = random() < 0.5 ? 'bright' : 'dark';
      if (context.bend && random() < profile.bendChance) blend.bend = true;
    }
    if (random() < profile.tintChance) blend.tint = true;
    return isBlendIn(blend) ? { id, blend } : null;
  }

  /** A GPU overlay's own blend (it holds no canvas blend-in). */
  function gpuBlend(id, context, profile) {
    const entry = context.entry || null;
    const modes = overlayModesFor(id, entry);
    const blend = { ...PLAIN_BLEND, mode: modes[Math.floor(random() * modes.length)] };
    if (overlayRow(id).under && random() < profile.underChance) blend.under = true;
    if (!entry?.fxCalm && random() < profile.maskChance / 2) blend.mask = random() < 0.5 ? 'bright' : 'dark';
    if (random() < profile.tintChance / 2) blend.tint = true;
    return blend;
  }

  /** Up to `count` GPU overlays for a set (none of the last set's), within
   *  their cost budget. */
  function pickGpu(context, count, maxRank, tag = null) {
    const chosen = [];
    const budget = OVERLAY_GPU_COST_BUDGET[context.quality] ?? OVERLAY_GPU_COST_BUDGET.high;
    let cost = 0;
    for (let slot = 0; slot < count; slot += 1) {
      const pool = [];
      for (const id of OVERLAY_IDS) {
        const row = overlayRow(id);
        if (!row.gpu || !row.shuffle || chosen.includes(id)) continue;
        if (context.allowed && !context.allowed.has(id)) continue;
        if (!overlayMoodAllowed(row, context)) continue;
        if (OVERLAY_COSTS.indexOf(row.cost) > maxRank) continue;
        if (last && last.includes(id)) continue;
        if (cost + OVERLAY_COST_UNITS[row.cost] > budget) continue;
        let odds = characterWeight(row.character, context.rhythm);
        if (tag && row.tags?.includes(tag)) odds *= OVERLAY_MOOD_WEIGHT;
        if (recentIds.some((set) => set.includes(id))) odds *= OVERLAY_RECENT_FACTOR;
        pool.push([id, odds]);
      }
      if (!pool.length) break;
      const id = pickWeighted(pool);
      chosen.push(id);
      cost += OVERLAY_COST_UNITS[overlayRow(id).cost];
    }
    return chosen;
  }

  function pickSet(context, profile) {
    const most = Math.max(0, Math.min(OVERLAY_MAX, context.maxCount ?? OVERLAY_MAX, OVERLAY_MAX_BY_QUALITY[context.quality] ?? OVERLAY_MAX));
    const total = Math.max(0, Math.min(OVERLAY_COMBINED_MAX, context.maxCount ?? OVERLAY_COMBINED_MAX));
    const gpuMost = context.gpu && !context.entry?.fxNone
      ? Math.min(total, OVERLAY_GPU_MAX[context.quality] ?? OVERLAY_GPU_MAX.high) : 0;
    if (!most && !gpuMost) return [];
    if (last?.length && profile.noneChance > 0 && random() < profile.noneChance) return [];
    let count = overlayCountFor(profile.countWeights, random());
    let gpuCount = 0;
    if (gpuMost > 0) {
      gpuCount = Math.min(gpuMost, overlayCountFor(profile.gpuWeights || [1], random()) - 1);
      if (profile.gpuWithin) {
        gpuCount = Math.min(gpuCount, count);
        count -= gpuCount;
      }
    }
    count = Math.min(most, count);
    gpuCount = Math.min(gpuCount, total - count);
    const budget = context.costBudget ?? Infinity;
    const maxRank = OVERLAY_COSTS.includes(context.costMax) ? OVERLAY_COSTS.indexOf(context.costMax) : OVERLAY_COSTS.length - 1;
    const tag = overlayMoodTag(context);
    const chosen = [];
    const roles = new Set();
    let cost = 0;
    for (let slot = 0; slot < count; slot += 1) {
      const pool = [];
      for (const id of OVERLAY_IDS) {
        const row = overlayRow(id);
        if (row.gpu || !row.shuffle || chosen.includes(id)) continue;
        if (context.allowed && !context.allowed.has(id)) continue;
        if (!overlayMoodAllowed(row, context)) continue;
        if (OVERLAY_COSTS.indexOf(row.cost) > maxRank) continue;
        if (last && last.includes(id)) continue;
        if (cost + OVERLAY_COST_UNITS[row.cost] > budget) continue;
        let odds = characterWeight(row.character, context.rhythm);
        if (tag && row.tags?.includes(tag)) odds *= OVERLAY_MOOD_WEIGHT;
        if (recentIds.some((set) => set.includes(id))) odds *= OVERLAY_RECENT_FACTOR;
        if (profile.preferDistinctRoles && roles.has(row.role)) odds *= OVERLAY_ROLE_REPEAT_FACTOR;
        pool.push([id, odds]);
      }
      if (!pool.length) break;
      const id = pickWeighted(pool);
      chosen.push(id);
      roles.add(overlayRow(id).role);
      cost += OVERLAY_COST_UNITS[overlayRow(id).cost];
    }
    const blendRoom = cost + OVERLAY_BLEND_COST <= budget;
    const blended = blendRoom ? pickBlend(chosen, context, profile) : null;
    if (blended) stats.blended += 1;
    const canvasItems = chosen.map((id) => ({ id, blend: blended?.id === id ? blended.blend : { ...PLAIN_BLEND } }));
    if (!gpuCount) return overlayOrder(canvasItems);
    const gpuItems = pickGpu(context, gpuCount, maxRank, tag).map((id) => ({ id, blend: gpuBlend(id, context, profile) }));
    stats.gpu += gpuItems.length;
    return overlayOrder([...canvasItems, ...gpuItems]);
  }

  /** Settings for each of `list` ([{ id, blend }]), freshly drawn. */
  function build(list, rnd = random) {
    const items = overlayOrder(list).map((item) => ({
      id: item.id, blend: { ...PLAIN_BLEND, ...(item.blend || {}) }, values: overlayValues(item.id, rnd),
    }));
    return { key: overlaysKey(items), ids: items.map((item) => item.id), items };
  }

  /** A fresh seed (from seedRandom, never `random`). */
  function newSeed() { return generateOverlaySeed(seedRandom); }

  /** `list` built with settings from `seed` (a fresh one when none), the
   *  trigger overlays' shared sync too: the same seed, the same settings.
   *  The combo carries its seed; `shared` says the sync was shared. */
  function buildSeeded(list, seed = null) {
    const used = typeof seed === 'string' && seed ? seed : newSeed();
    const rnd = seededRandom(seedToNumber(used));
    const combo = build(list, rnd);
    const shared = shareSync(combo.items, rnd);
    return { ...combo, seed: used, shared };
  }

  /** What can actually draw from a saved set under the current caps. */
  function favouritePlan(context, items) {
    let drawn = overlaysDrawnFor(context.entry || null, items)
      .filter((item) => (!context.allowed || context.allowed.has(item.id)) && (context.gpu || !isGpuOverlay(item.id)));
    const most = Math.max(0, Math.min(OVERLAY_MAX, context.maxCount ?? OVERLAY_MAX, OVERLAY_MAX_BY_QUALITY[context.quality] ?? OVERLAY_MAX));
    const total = Math.max(0, Math.min(OVERLAY_COMBINED_MAX, context.maxCount ?? OVERLAY_COMBINED_MAX));
    const gpuMost = Math.min(total, OVERLAY_GPU_MAX[context.quality] ?? OVERLAY_GPU_MAX.high);
    const budget = context.costBudget ?? Infinity;
    const gpuBudget = OVERLAY_GPU_COST_BUDGET[context.quality] ?? OVERLAY_GPU_COST_BUDGET.high;
    const unitsOf = (list) => list.reduce((sum, item) => sum + OVERLAY_COST_UNITS[overlayRow(item.id).cost]
      + (isBlendIn(item.blend) ? OVERLAY_BLEND_COST : 0), 0);
    const heaviestOf = (list) => list.reduce((a, b) => (OVERLAY_COST_UNITS[overlayRow(b.id).cost] > OVERLAY_COST_UNITS[overlayRow(a.id).cost] ? b : a));
    for (;;) {
      const canvas = drawn.filter((item) => !isGpuOverlay(item.id));
      const gpu = drawn.filter((item) => isGpuOverlay(item.id));
      const gpuUnits = gpu.reduce((sum, item) => sum + OVERLAY_COST_UNITS[overlayRow(item.id).cost], 0);
      let from = null;
      if (canvas.length && (canvas.length > most || unitsOf(canvas) > budget)) from = canvas;
      else if (gpu.length && (gpu.length > gpuMost || gpuUnits > gpuBudget)) from = gpu;
      else if (drawn.length > total) from = gpu.length ? gpu : canvas;
      if (!from) break;
      const heaviest = heaviestOf(from);
      drawn = drawn.filter((item) => item !== heaviest);
    }
    return drawn;
  }

  function favouriteSet(context) {
    const usable = new Map();
    for (const entry of context.favourites) {
      const parsed = parseOverlayFavourite(entry);
      if (!parsed) continue;
      const items = parsed.tokens.map(readOverlayToken).filter((item) => item && overlayRow(item.id));
      const drawn = favouritePlan(context, items);
      if (drawn.length) usable.set(entry, { parsed, items, drawn });
    }
    const entry = pickOverlayFavourite([...usable.keys()], recentFavourites, random);
    if (!entry) return null;
    recentFavourites.push(entry);
    if (recentFavourites.length > OVERLAY_FAVOURITE_RECENT) recentFavourites.shift();
    const { parsed, items, drawn } = usable.get(entry);
    // Seed the full set before taking the visible subset.
    const full = buildSeeded(items, parsed.seed);
    const kept = drawn.map((item) => ({ ...item, values: full.items.find((other) => other.id === item.id).values }));
    return {
      key: overlaysKey(kept), ids: kept.map((item) => item.id), items: kept, seed: full.seed, shared: full.shared, favourite: entry,
    };
  }

  /**
   * The next set (not counted as shown: shown() does that).
   * @param {object} context
   *   maxCount    most overlays now (quality, step-down)
   *   costBudget  cost units allowed now
   *   costMax     the heaviest cost class ('light' | 'medium' | 'heavy')
   *   entry       the scene's scenes.js row (calm rule)
   *   blendIns    a blend-in may be picked
   *   bend        bending may be picked
   *   allowed     Set of ids, or null
   *   mood        the mood now (mood.js; overlays with `moods`)
   *   intent      'drop' | 'section' | null (a roll's reason)
   *   lift        the section's lift (structure.js; section picks)
   *   density     'normal' (default) | 'wild' (overlay-density.js)
   *   pool        'all' (default) | 'favourites': whole saved sets
   *   favourites  the saved sets (strings; none: every overlay)
   */
  function next(context = {}) {
    stats.rolls += 1;
    // Nothing may be drawn: the empty set, whatever showed before (no
    // retries: an empty set twice running cannot be helped here).
    if (context.maxCount !== undefined && context.maxCount !== null && !(context.maxCount > 0)) {
      stats.empty += 1;
      return build([]);
    }
    if (context.pool === 'favourites' && Array.isArray(context.favourites) && context.favourites.length) {
      const picked = favouriteSet(context);
      if (picked) {
        const { shared, ...saved } = picked;
        stats.favourites += 1;
        if (shared) stats.sharedSync += 1;
        return saved;
      }
    }
    const profile = overlayDensityProfile(context.density);
    let list = pickSet(context, profile);
    for (let tries = 0; tries < 12; tries += 1) {
      const key = overlaysKey(list);
      const repeat = list.length ? recentSets.includes(key) : !last?.length;
      if (!repeat) break;
      stats.retries += 1;
      list = pickSet(context, profile);
    }
    if (!list.length) stats.empty += 1;
    const { shared, ...combo } = buildSeeded(list);
    if (shared) stats.sharedSync += 1;
    return combo;
  }

  function shown(combo) {
    const ids = combo?.items ? combo.items.map((item) => item.id) : [];
    last = ids.slice();
    lastKeyed = ids.length > 0;
    if (ids.length) {
      recentSets.push(overlaysKey(combo.items));
      if (recentSets.length > OVERLAY_RECENT_SETS) recentSets.shift();
    }
    recentIds.push(ids);
    if (recentIds.length > 3) recentIds.shift();
  }

  /** The set showing was cut to `combo` (fewer, or none): the history says
   *  what is shown, in place of what was rolled (no new entry). */
  function cut(combo) {
    const items = combo?.items || [];
    const ids = items.map((item) => item.id);
    last = ids.slice();
    if (recentIds.length) recentIds[recentIds.length - 1] = ids;
    if (lastKeyed) recentSets.pop();
    lastKeyed = ids.length > 0;
    if (lastKeyed) recentSets.push(overlaysKey(items));
  }

  return {
    next,
    build,
    buildSeeded,
    newSeed,
    shown,
    cut,
    get last() { return last ? last.slice() : null; },
    get recent() { return recentSets.slice(); },
    stats,
  };
}
