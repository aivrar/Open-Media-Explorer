/**
 * Effect density (effects phase 3): how full the FX shuffle's sets are
 * (fx-shuffle.js reads the profile; the panel's "Effect shuffle: Normal /
 * Wild" choice picks it, saved as visualizerFxDensity). Mirrors
 * overlay-density.js.
 *
 *   normal  one effect up to the Strength's count, at even odds (as before),
 *           now taking effects of different roles first
 *   wild    always three effects where three may be drawn (the quality, a
 *           calm scene and the step-down still cap it), a weight budget three
 *           times the Strength's (Kaleido Spin with Halftone and Bloom
 *           fits), every link slot used, never a plain picture, and a fresh
 *           set every reRollBars bars while the shuffle is on
 *
 * Per profile:
 *   countWeights         odds of 1, 2 and 3 effects (capped by what is allowed)
 *   minCount             the count the Strength allows is raised to this
 *                        (0: the Strength's own)
 *   weightBudget         the Strength's weight budget times this
 *   linkBoost            share of FX_MAX_ACTIVE link slots used (0: the
 *                        Strength's own count)
 *   noneChance           times the Strength's chance of a plain picture
 *   reRollBars           a fresh set every this many bars (0: none)
 *   preferDistinctRoles  a set takes effects of different roles first
 *                        (fx-catalog.js FX_ROLES)
 */

export const FX_DENSITY_MODES = Object.freeze(['normal', 'wild']);
export const DEFAULT_FX_DENSITY = 'normal';
export const FX_DENSITY_LABELS = Object.freeze({ normal: 'Normal', wild: 'Wild' });

/** 'normal' | 'wild' (anything else: the default). */
export function normalizeFxDensity(value) {
  return FX_DENSITY_MODES.includes(value) ? value : DEFAULT_FX_DENSITY;
}

export const FX_DENSITY_PROFILES = Object.freeze({
  normal: Object.freeze({
    countWeights: Object.freeze([1, 1, 1]),
    minCount: 0,
    weightBudget: 1.0,
    linkBoost: 0,
    noneChance: 1,
    reRollBars: 0,
    preferDistinctRoles: true,
  }),
  wild: Object.freeze({
    countWeights: Object.freeze([0, 0, 1.0]),
    minCount: 3,
    weightBudget: 3.0,
    linkBoost: 1.0,
    noneChance: 0,
    reRollBars: 8,
    preferDistinctRoles: true,
  }),
});

/** An effect whose role the set already has counts this much. */
export const FX_ROLE_REPEAT_FACTOR = 0.1;

/** The profile for density `value` (normalized). */
export const fxDensityProfile = (value) => FX_DENSITY_PROFILES[normalizeFxDensity(value)];

/** How many effects (1 to `most`) for a roll `roll` (0 to 1) under the
 *  first `most` of `weights`. With even weights this is 1 + floor(roll *
 *  most), the count the shuffle drew before densities. */
export function fxCountFor(weights, most, roll) {
  const list = weights.slice(0, Math.max(1, most));
  const total = list.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return Math.max(1, most);
  let left = roll * total;
  for (let index = 0; index < list.length; index += 1) {
    left -= list[index];
    if (left < 0) return index + 1;
  }
  return list.length;
}

/** A fresh set every `every` bars while on (Wild: 8): step(bars, on, every)
 *  is true when the bar count (drift.js's clock) has crossed into the next
 *  stretch since the last step. Off, no clock or 0 bars: nothing, and the
 *  count starts again when it comes on. (As overlay-controller.js
 *  createOverlayReroll.) */
export function createFxReroll() {
  let mark = null;
  return {
    step(bars, on, every) {
      if (!on || !(every > 0) || !Number.isFinite(bars)) { mark = null; return false; }
      const stretch = Math.floor(bars / every);
      if (mark === null || stretch === mark) { mark = stretch; return false; }
      mark = stretch;
      return true;
    },
    reset() { mark = null; },
    get mark() { return mark; },
  };
}
