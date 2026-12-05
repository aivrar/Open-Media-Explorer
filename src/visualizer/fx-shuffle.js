/**
 * FX shuffle: which post effects (fx-catalog.js) are on, with which values,
 * and which of their parameters move with the music. Seedable, like the
 * scene shuffle (shuffle.js), and rebuilt from the shuffle audit's findings
 * on Psychedelia's look shuffle:
 *
 *   Stuck values   Psychedelia jittered each value around its default and
 *                  clamped, so many sat on one value (mix 0.8, opacity 0.65,
 *                  god rays threshold 0.5). Here every value is drawn
 *                  uniformly from a curated range (fx-catalog.js), integers
 *                  and choices uniformly from theirs; no range includes a
 *                  value that does nothing (pixelate 1, wave 0, grain 0).
 *   Repeats        58% of Psychedelia's "Preserve" shuffles kept the same FX.
 *                  Here no FX of the combination showing comes back in the
 *                  next one, no combination comes back within the last
 *                  FX_RECENT_COMBOS, and FX used in the last few
 *                  combinations count less.
 *   Mush           a combination's weights (how much each FX changes the
 *                  picture) add up to no more than the intensity's budget,
 *                  at most one FX per group (geometry, image-replacing,
 *                  feedback, glow, retro) and never a clashing pair; its
 *                  cost classes stay under the cost budget the quality allows.
 *   Links          Psychedelia linked cameras and formulas (32%), duplicated
 *                  links (7.2%) and forced its global reactions on. Here the
 *                  links are generated afresh per combination: at most one
 *                  per FX and the intensity's count in all, no duplicates,
 *                  only on the params fx-catalog.js marks, with the source
 *                  matched to the param (punch: kick or snare; size: bass or
 *                  loudness; detail: hats or treble; with slow drift on, size
 *                  and detail may also breathe with the swell, swell.js), and
 *                  every one has to
 *                  pass reactor.js linkRuleViolation (no light, rates, jumps
 *                  or clock-scaled params). Global reactions are a setting
 *                  of their own (fx-reactions.js), never switched on by this.
 *   Mood           FX tagged with the music's mood count FX_MOOD_WEIGHT
 *                  times (calm -> calm, energetic -> lively).
 *
 *   Frozen       a rate that crosses zero ([lo, hi, 'signed'], fx-catalog.js)
 *                is drawn either way at even odds, never nearly still.
 *   Saved sets   every combination carries a seed of its own (combo.seed,
 *                fx-favourites.js) from a generator of its own
 *                (`seedRandom`), and next() draws its values from it, each
 *                effect from fxSeedForId(seed, id): buildSeeded(ids, seed)
 *                gives them again at the Strength asked for. context.pool
 *                'favourites' with saved sets (context.favourites) shuffles
 *                whole saved sets; with none usable, every effect as before.
 *
 *   Density      context.density 'normal' | 'wild' (fx-density.js): how
 *                many effects, how much weight and how many links a set
 *                takes. Wild always aims for three.
 *   Roles        after the first, an effect whose role (fx-catalog.js
 *                FX_ROLES: warp, optic, echo, finish) the set already has
 *                counts FX_ROLE_REPEAT_FACTOR as much, so sets mix a warp,
 *                a colour and a glow or finish instead of three washes.
 *   New settings rerollValues(ids) gives the same effects again with a new
 *                seed: fresh values and links.
 *
 * The combination comes out in the chain's order (by role, then the
 * library's: fx-catalog.js fxChainSort), so the same set always looks the
 * same and has one key ("a+b+c").
 */

import {
  FX_COSTS, FX_COST_UNITS, FX_SIGNED_DEADZONE, fxChainSort, fxClash,
} from './fx-catalog.js';
import {
  FX_ROLE_REPEAT_FACTOR, fxCountFor, fxDensityProfile,
} from './fx-density.js';
import {
  FX_FAVOURITE_RECENT, fxSeedForId, generateFxSeed, parseFxFavourite, pickFxFavourite,
} from './fx-favourites.js';
import { linkRuleViolation } from './reactor.js';
import { characterWeight, moodTag, seededRandom } from './shuffle.js';
import { fxDriftPlan } from './drift.js';

export const FX_INTENSITIES = Object.freeze(['subtle', 'normal', 'strong']);
export const DEFAULT_FX_INTENSITY = 'normal';

/** Per intensity: most FX, weight budget, most links, how far into a
 *  strength range values go, link amount scale, chance of a plain picture. */
export const FX_BUDGETS = Object.freeze({
  subtle: Object.freeze({
    count: 1, weight: 0.8, links: 1, strength: 0.55, amount: 0.7, none: 0.15,
  }),
  normal: Object.freeze({
    count: 2, weight: 1.4, links: 2, strength: 0.8, amount: 1, none: 0.08,
  }),
  strong: Object.freeze({
    count: 3, weight: 2.1, links: 3, strength: 1, amount: 1.25, none: 0.04,
  }),
});

/** Most FX at once on any computer, and per quality. */
export const FX_MAX_ACTIVE = 3;
export const FX_MAX_BY_QUALITY = Object.freeze({ high: 3, medium: 3, low: 2 });
/** Cost units (fx-catalog.js FX_COST_UNITS) a combination may use, per quality. */
export const FX_COST_BUDGET = Object.freeze({ high: 6, medium: 5, low: 3 });

export const FX_RECENT_COMBOS = 8;
/** FX used in the last FX_RECENT_FX combinations count this much. */
export const FX_RECENT_FX = 3;
export const FX_RECENT_FACTOR = 0.3;
export const FX_MOOD_WEIGHT = 2.5;
/** The seeds' generator's own fixed start when none is given. */
const FX_SEED_STREAM = 0x5eedf0f0;
/** The links of a seeded set are drawn from fxSeedForId(seed, this): not an
 *  effect id's shape, so never one effect's own stream. */
const LINKS_STREAM = '+links';

/** Link sources per kind of param, with their odds. */
export const FX_LINK_SOURCES = Object.freeze({
  punch: Object.freeze([['kick', 0.7], ['snare', 0.3]]),
  size: Object.freeze([['bass', 0.6], ['level', 0.2], ['mid', 0.2]]),
  detail: Object.freeze([['hat', 0.6], ['high', 0.4]]),
});
/** The same with slow drift on: a size or a fine detail may also breathe
 *  with the swell (swell.js) instead of following each bass swing or hat;
 *  a punchy param keeps its hits, where a hit reads well. */
export const FX_LINK_SOURCES_SWELL = Object.freeze({
  punch: FX_LINK_SOURCES.punch,
  size: Object.freeze([['bass', 0.45], ['level', 0.15], ['bassSwell', 0.25], ['swell', 0.15]]),
  detail: Object.freeze([['hat', 0.4], ['high', 0.3], ['swell', 0.3]]),
});
/** A link's amount (a share of its param's range per unit of source), before
 *  the intensity's scale. */
export const FX_LINK_AMOUNT = Object.freeze([0.08, 0.18]);

// Mood moves strength and link draws within the intensity's existing range.
function strengthRoll(random, mood) {
  const roll = random();
  if (mood === 'calm') return 0.82 * roll;
  if (mood === 'energetic') return 0.18 + 0.82 * roll;
  return roll;
}

export function normalizeFxIntensity(value) {
  return FX_INTENSITIES.includes(value) ? value : DEFAULT_FX_INTENSITY;
}

/** The key of a set of FX ids (in chain order): "a+b+c", '' for none. */
export function fxKey(ids) { return (ids || []).join('+'); }

/** A param definition shaped for linkRuleViolation (from the library's
 *  params map: name -> { min, max, default, type }). */
function paramRow(fx, name) {
  const p = fx.def.params[name];
  return p ? {
    name, min: p.min, max: p.max, type: p.type || 'float',
  } : null;
}

/** linkRuleViolation's view of an FX: its params and shader. */
export function fxRuleDef(fx) {
  return {
    name: fx.id,
    params: Object.keys(fx.def.params).map((name) => paramRow(fx, name)),
    shader: fx.def.src,
    specialize: [],
  };
}

/** Why `param` of `fx` may not move with the music (null: it may). */
export function fxLinkViolation(fx, param) {
  if (!fx?.links?.[param]) return 'not marked linkable';
  return linkRuleViolation(fxRuleDef(fx), paramRow(fx, param));
}

const pickWeighted = (pairs, random) => {
  let total = 0;
  for (const [, weight] of pairs) total += weight;
  let roll = random() * total;
  for (const [value, weight] of pairs) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return pairs[pairs.length - 1][0];
};

/** The [lo, hi] a link on `name` may push within (its curated range). */
export function fxRangeBounds(fx, name) {
  const spec = fx.ranges[name];
  const p = fx.def.params[name];
  if (Array.isArray(spec)) return [spec[0], spec[1]];
  if (spec && Array.isArray(spec.strength)) return [spec.strength[0], spec.strength[1]];
  return [p.min, p.max];
}

/** A signed rate of [lo, hi] (lo < 0 < hi) from one roll in [0, 1): the
 *  lower half of the rolls goes below zero, the upper half above (even
 *  odds), each uniform from FX_SIGNED_DEADZONE of its end out to the end. */
export function fxSignedValue(lo, hi, roll) {
  const down = roll < 0.5;
  const t = Math.min(1, Math.max(0, down ? roll * 2 : (roll - 0.5) * 2));
  const end = down ? lo : hi;
  const near = end * FX_SIGNED_DEADZONE;
  return near + t * (end - near);
}

/** Values for `fx`: every param drawn from its curated range (strength
 *  ranges only as far as `strength` of the way), the rest its default. */
export function fxValues(fx, random, strength = 1, mood) {
  const values = {};
  for (const [name, p] of Object.entries(fx.def.params)) {
    const spec = fx.ranges[name];
    let value = p.default;
    if (typeof spec === 'number') value = spec;
    else if (Array.isArray(spec)) {
      const [lo, hi, kind] = spec;
      if (kind === 'int') value = lo + Math.floor(random() * (hi - lo + 1));
      else value = kind === 'signed' ? fxSignedValue(lo, hi, random()) : lo + random() * (hi - lo);
    } else if (spec && Array.isArray(spec.pick)) {
      value = spec.pick[Math.floor(random() * spec.pick.length)];
    } else if (spec && Array.isArray(spec.strength)) {
      const [lo, hi] = spec.strength;
      value = lo + strengthRoll(random, mood) * (hi - lo) * strength;
    }
    values[name] = value;
  }
  return values;
}

/** Links for a combination: `fxList` [{ fx, values }], at most `max`, one
 *  per FX, sources by kind; every one passes the link rule. Returns
 *  [{ fx: id, param, source, amount, min, max, span }]. */
export function fxLinks(fxList, random, { max = 2, amountScale = 1, swell = false, mood } = {}) {
  const table = swell ? FX_LINK_SOURCES_SWELL : FX_LINK_SOURCES;
  const candidates = [];
  for (const { fx } of fxList) {
    const params = Object.keys(fx.links).filter((param) => !fxLinkViolation(fx, param));
    if (params.length) candidates.push({ fx, params });
  }
  // Shuffled (Fisher-Yates), then one each from the front.
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [candidates[index], candidates[other]] = [candidates[other], candidates[index]];
  }
  const links = [];
  const sourcesUsed = new Set();
  for (const { fx, params } of candidates) {
    if (links.length >= max) break;
    const param = params[Math.floor(random() * params.length)];
    const kind = fx.links[param];
    // A different source from the links before where the kind has one.
    const choices = table[kind].filter(([source]) => !sourcesUsed.has(source));
    const source = pickWeighted(choices.length ? choices : table[kind], random);
    sourcesUsed.add(source);
    const [lo, hi] = fxRangeBounds(fx, param);
    const [aLo, aHi] = FX_LINK_AMOUNT;
    links.push({
      fx: fx.id, param, source, amount: (aLo + strengthRoll(random, mood) * (aHi - aLo)) * amountScale, min: lo, max: hi, span: hi - lo,
    });
  }
  return links;
}

/** The slow drift of effect `fx` (drift.js fxDriftPlan): its params marked
 *  linkable that pass the link rule, inside the ranges the shuffle draws
 *  them from; everything from its id. */
export function fxDriftFor(fx) {
  const linkable = Object.keys(fx?.links || {}).filter((param) => !fxLinkViolation(fx, param));
  return fxDriftPlan(fx, linkable, (name) => fxRangeBounds(fx, name));
}

/**
 * @param {object} options
 * @param {Array} options.catalog  fx-catalog.js fxCatalog()
 * @param {() => number} [options.random]
 * @param {() => number} [options.seedRandom] the seeds' own generator (the
 *   same fixed one by default, so two shuffles with the same `random` make
 *   the same combinations; the tab gives Math.random)
 */
export function createFxShuffle({ catalog, random = seededRandom(Date.now()), seedRandom = seededRandom(FX_SEED_STREAM) } = {}) {
  const byId = new Map(catalog.map((fx) => [fx.id, fx]));
  // The catalog in the chain's order (by role): every set comes out so. The
  // pool is still walked in the catalog's own order.
  const chain = fxChainSort(catalog);
  const recentFavourites = []; // saved sets shuffled to, newest last
  const recentCombos = []; // keys, newest last
  const recentFx = []; // sets of ids, newest last
  let last = null; // the combination showing now (ids)
  let lastKeyed = false; // recentCombos ends with the key of the one showing
  const stats = {
    rolls: 0, retries: 0, empty: 0, favourites: 0,
  };
  let swellLinks = false; // links may read the swell (slow drift on)

  function inRecentFx(id) {
    for (const set of recentFx) if (set.includes(id)) return true;
    return false;
  }

  /** One attempt at a set of ids. */
  function pickIds(context) {
    const budget = FX_BUDGETS[normalizeFxIntensity(context.intensity)];
    const profile = fxDensityProfile(context.density);
    const allowedMost = Math.min(FX_MAX_ACTIVE, context.maxCount ?? FX_MAX_ACTIVE);
    const most = Math.max(0, Math.min(Math.max(budget.count, profile.minCount), allowedMost));
    if (!most) return [];
    // A plain picture now and then, never twice running (never in Wild).
    const mood = context.intent === 'drop' ? 'energetic' : context.mood;
    const calm = mood === 'calm';
    const energetic = mood === 'energetic';
    const none = budget.none * profile.noneChance * (calm ? 1.4 : (energetic ? 0.7 : 1));
    if (last?.length && random() < none) return [];
    const roll = random();
    const countRoll = calm ? roll ** 1.5 : (energetic ? roll ** (1 / 1.5) : roll);
    const count = fxCountFor(profile.countWeights, most, countRoll);
    const weightMax = budget.weight * profile.weightBudget;
    const costMax = Math.min(context.costBudget ?? FX_COST_BUDGET.high, FX_COST_BUDGET.high);
    // The cost filter the scene shuffle uses (its 'light' or 'medium'): no
    // effect of a heavier class, whatever the budget left.
    const costMaxRank = FX_COSTS.includes(context.costMax) ? FX_COSTS.indexOf(context.costMax) : FX_COSTS.length - 1;
    const tag = moodTag(mood);
    const fill = () => {
      const chosen = [];
      let weight = 0;
      let cost = 0;
      const groups = new Set();
      const roles = new Set();
      for (let slot = 0; slot < count; slot += 1) {
        const pool = [];
        for (const fx of catalog) {
          if (context.allowed && !context.allowed.has(fx.id)) continue;
          if (costMaxRank < FX_COSTS.length - 1 && FX_COSTS.indexOf(fx.cost) > costMaxRank) continue;
          if (last && last.includes(fx.id)) continue; // no FX twice running
          if (chosen.some((other) => fxClash(other.id, fx.id))) continue;
          if (fx.groups.some((group) => groups.has(group))) continue;
          if (weight + fx.weight > weightMax + 1e-9) continue;
          if (cost + FX_COST_UNITS[fx.cost] > costMax) continue;
          let odds = characterWeight(fx.character, context.rhythm);
          if (tag && fx.tags.includes(tag)) odds *= FX_MOOD_WEIGHT;
          if (inRecentFx(fx.id)) odds *= FX_RECENT_FACTOR;
          if (profile.preferDistinctRoles && fx.role && roles.has(fx.role)) odds *= FX_ROLE_REPEAT_FACTOR;
          pool.push([fx, odds]);
        }
        if (!pool.length) break;
        const fx = pickWeighted(pool, random);
        chosen.push(fx);
        weight += fx.weight;
        cost += FX_COST_UNITS[fx.cost];
        for (const group of fx.groups) groups.add(group);
        if (fx.role) roles.add(fx.role);
      }
      return chosen;
    };
    let chosen = fill();
    // Wild aims for the whole count: a set that ran out of room is tried
    // again a few times (the fullest kept).
    for (let tries = 0; profile.minCount && chosen.length < count && tries < 4; tries += 1) {
      const again = fill();
      if (again.length > chosen.length) chosen = again;
    }
    return chain.filter((fx) => chosen.includes(fx)).map((fx) => fx.id);
  }

  /** Values and links for `ids` (in chain order). */
  function build(ids, intensity = DEFAULT_FX_INTENSITY, rnd = random, mood) {
    const budget = FX_BUDGETS[normalizeFxIntensity(intensity)];
    const list = chain.filter((fx) => ids.includes(fx.id)).map((fx) => ({ fx, values: fxValues(fx, rnd, budget.strength, mood) }));
    const links = fxLinks(list, rnd, { max: budget.links, amountScale: budget.amount, swell: swellLinks, mood });
    const weight = list.reduce((sum, item) => sum + item.fx.weight, 0);
    const cost = list.reduce((sum, item) => sum + FX_COST_UNITS[item.fx.cost], 0);
    return {
      key: fxKey(list.map((item) => item.fx.id)),
      ids: list.map((item) => item.fx.id),
      fx: list.map((item) => ({ id: item.fx.id, values: item.values, links: links.filter((link) => link.fx === item.fx.id) })),
      links,
      weight,
      cost,
      intensity: normalizeFxIntensity(intensity),
    };
  }

  /** A fresh seed (from seedRandom, never `random`). */
  function newSeed() { return generateFxSeed(seedRandom); }

  /**
   * `ids` built with values from `seed` (a fresh one when none): each
   * effect's from seededRandom(fxSeedForId(seed, id)) at the Strength asked
   * for (`context.strength` or `context.intensity`: 'subtle' | 'normal' |
   * 'strong'), so another effect beside it never changes them; the links
   * from the seed too. The seed records a calm or energetic roll so a
   * favorite can recall its strength and link amounts at the chosen Strength.
   * Unmarked seeds use the original uniform draws.
   */
  function buildSeeded(ids, seed = null, context = {}) {
    const [baseSeed, savedMood] = (typeof seed === 'string' && seed ? seed : newSeed()).split('~');
    const mood = savedMood ?? context.mood;
    const used = mood === 'calm' || mood === 'energetic' ? `${baseSeed}~${mood}` : baseSeed;
    const intensity = normalizeFxIntensity(context.strength ?? context.intensity);
    const budget = FX_BUDGETS[intensity];
    // Wild (fx-density.js linkBoost) uses every link slot.
    const boost = fxDensityProfile(context.density).linkBoost;
    const list = chain.filter((fx) => ids.includes(fx.id))
      .map((fx) => ({ fx, values: fxValues(fx, seededRandom(fxSeedForId(baseSeed, fx.id)), budget.strength, mood) }));
    const links = fxLinks(list, seededRandom(fxSeedForId(baseSeed, LINKS_STREAM)), {
      max: Math.max(budget.links, Math.round(FX_MAX_ACTIVE * boost)), amountScale: budget.amount, swell: swellLinks, mood,
    });
    return {
      key: fxKey(list.map((item) => item.fx.id)),
      ids: list.map((item) => item.fx.id),
      fx: list.map((item) => ({ id: item.fx.id, values: item.values, links: links.filter((link) => link.fx === item.fx.id) })),
      links,
      weight: list.reduce((sum, item) => sum + item.fx.weight, 0),
      cost: list.reduce((sum, item) => sum + FX_COST_UNITS[item.fx.cost], 0),
      intensity,
      seed: used,
    };
  }

  /** "Same effects, new settings": exactly the effects `ids` (those this
   *  build has, in chain order) with a brand-new seed (never
   *  `context.avoidSeed`, the one showing), so fresh values and links.
   *  `context` as buildSeeded (strength or intensity, mood, density). */
  function rerollValues(ids, context = {}) {
    const avoidSeed = context.avoidSeed?.split('~')[0];
    let seed = newSeed();
    for (let tries = 0; seed === avoidSeed && tries < 8; tries += 1) seed = newSeed();
    if (seed === avoidSeed) {
      seed = ((Number.parseInt(seed, 36) + 1) % 36 ** seed.length).toString(36).padStart(seed.length, '0');
    }
    return buildSeeded(ids || [], seed, context);
  }

  /** The effects of saved set `ids` the shuffle may draw now (`context` as
   *  next()): ones this build has, allowed here, of an allowed cost class,
   *  the later of a clashing pair left out, then the heaviest left out
   *  while there are more than maxCount or they cost more than costBudget. */
  function favouriteIds(context, ids) {
    const costMaxRank = FX_COSTS.includes(context.costMax) ? FX_COSTS.indexOf(context.costMax) : FX_COSTS.length - 1;
    const kept = [];
    for (const fx of chain) {
      if (!ids.includes(fx.id)) continue;
      if (context.allowed && !context.allowed.has(fx.id)) continue;
      if (FX_COSTS.indexOf(fx.cost) > costMaxRank) continue;
      if (kept.some((other) => fxClash(other.id, fx.id))) continue;
      kept.push(fx);
    }
    const most = Math.max(0, Math.min(FX_MAX_ACTIVE, context.maxCount ?? FX_MAX_ACTIVE));
    const budget = Math.min(context.costBudget ?? FX_COST_BUDGET.high, FX_COST_BUDGET.high);
    const units = (list) => list.reduce((sum, fx) => sum + FX_COST_UNITS[fx.cost], 0);
    while (kept.length && (kept.length > most || units(kept) > budget)) {
      const heaviest = kept.reduce((a, b) => (FX_COST_UNITS[b.cost] >= FX_COST_UNITS[a.cost] ? b : a));
      kept.splice(kept.indexOf(heaviest), 1);
    }
    return kept.map((fx) => fx.id);
  }

  /** A whole saved set of context.favourites, not one of the last few
   *  (pickFxFavourite), as far as it may be drawn now (favouriteIds), with
   *  its seed's values at the Strength asked for; null when none may. */
  function favouriteCombo(context) {
    const usable = new Map();
    for (const entry of context.favourites) {
      const parsed = parseFxFavourite(entry);
      const ids = parsed ? favouriteIds(context, parsed.ids) : [];
      if (ids.length) usable.set(entry, { parsed, ids });
    }
    const entry = pickFxFavourite([...usable.keys()], recentFavourites, random);
    if (!entry) return null;
    const { parsed, ids } = usable.get(entry);
    return { ...buildSeeded(ids, parsed.seed, { intensity: context.intensity }), favourite: entry };
  }

  /**
   * The next combination (not yet counted as shown: shown() does that).
   * @param {object} context
   *   intensity  'subtle' | 'normal' | 'strong'
   *   mood       'calm' | 'steady' | 'energetic'
   *   maxCount   most FX now (quality, step-down)
   *   costBudget cost units allowed now
   *   costMax    heaviest cost class allowed ('light' | 'medium' | 'heavy';
   *              the scene shuffle's cost filter)
   *   allowed    Set of ids, or null for all
   *   density    'normal' (default) | 'wild' (fx-density.js)
   *   pool       'all' (default) | 'favourites': whole saved sets
   *   favourites the saved sets (strings; none usable: every effect)
   */
  function next(context = {}) {
    stats.rolls += 1;
    // Nothing may be drawn: the empty set, whatever showed before (an empty
    // set twice running cannot be helped here; no retries).
    if (context.maxCount !== undefined && context.maxCount !== null && !(context.maxCount > 0)) {
      stats.empty += 1;
      return build([], context.intensity);
    }
    if (context.pool === 'favourites' && Array.isArray(context.favourites) && context.favourites.length) {
      const saved = favouriteCombo(context);
      if (saved) {
        stats.favourites += 1;
        return saved;
      }
    }
    let ids = pickIds(context);
    for (let tries = 0; tries < 12; tries += 1) {
      const key = fxKey(ids);
      const repeat = ids.length ? recentCombos.includes(key) : !last?.length;
      if (!repeat) break;
      stats.retries += 1;
      ids = pickIds(context);
    }
    if (!ids.length) stats.empty += 1;
    const mood = context.intent === 'drop' ? 'energetic' : context.mood;
    // The stream is drawn on as before (so the picks after this one stay as
    // they were); the values and links shown come from the set's own seed,
    // so a star gives them again.
    build(ids, context.intensity, random, mood);
    return buildSeeded(ids, null, { intensity: context.intensity, density: context.density, mood });
  }

  /** `combo` is now showing: remembered against repeats. */
  function shown(combo) {
    const ids = combo?.ids || [];
    if (combo?.favourite && ids.length) {
      recentFavourites.push(combo.favourite);
      if (recentFavourites.length > FX_FAVOURITE_RECENT) recentFavourites.shift();
    }
    last = ids.slice();
    lastKeyed = ids.length > 0;
    if (ids.length) {
      recentCombos.push(fxKey(ids));
      if (recentCombos.length > FX_RECENT_COMBOS) recentCombos.shift();
    }
    recentFx.push(ids.slice());
    if (recentFx.length > FX_RECENT_FX) recentFx.shift();
  }

  /** The combination showing was cut to `combo` (fewer, or none): the
   *  history says what is shown, in place of what was rolled (no new entry),
   *  so the repeat rules judge what was really on the screen. */
  function cut(combo) {
    const ids = combo?.ids || [];
    last = ids.slice();
    if (recentFx.length) recentFx[recentFx.length - 1] = ids.slice();
    if (lastKeyed) recentCombos.pop();
    lastKeyed = ids.length > 0;
    if (lastKeyed) recentCombos.push(fxKey(ids));
  }

  return {
    next,
    build,
    buildSeeded,
    rerollValues,
    newSeed,
    shown,
    cut,
    byId,
    /** Links made from now on may read the swell (slow drift on). */
    setSwellLinks(on) { swellLinks = on === true; },
    get swellLinks() { return swellLinks; },
    get last() { return last ? last.slice() : null; },
    get recent() { return recentCombos.slice(); },
    stats,
  };
}
