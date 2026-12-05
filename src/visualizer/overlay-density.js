/**
 * Overlay density: how full the overlay shuffle's sets are (overlay-shuffle.js
 * reads the profile; the panel's "Overlay shuffle: Normal / Wild" choice
 * picks it, saved as visualizerOverlayDensity).
 *
 *   normal  one to three overlays, a few empty sets, a blend-in in about
 *           three sets in four (as before, with fuller sets)
 *   wild    two or three overlays (three mostly), never an empty set, always
 *           a blend-in where one fits, livelier blends, and a fresh set every
 *           reRollBars bars while the shuffle is on
 *
 * Per profile:
 *   countWeights         odds of 1, 2 and 3 overlays (capped by maxCount)
 *   noneChance           a set with nothing in it (never twice running)
 *   blendChance          one overlay of the set is blended in
 *   underChance ...      each part of that blend-in (as overlay-shuffle.js)
 *   reRollBars           a fresh set every this many bars (0: none)
 *   preferDistinctRoles  a set takes overlays of different roles first
 *                        (overlay-catalog.js OVERLAY_ROLES)
 *   gpuWeights           odds of 0, 1 and 2 GPU shader overlays (phase 4A;
 *                        only where the tab can draw them, capped by the
 *                        quality's OVERLAY_GPU_MAX)
 *   gpuWithin            the GPU ones are part of the set's count (Normal:
 *                        one to three in all); else on top of it (Wild: two
 *                        or three canvas overlays and one or two GPU ones)
 */

export const OVERLAY_DENSITY_MODES = Object.freeze(['normal', 'wild']);
export const DEFAULT_OVERLAY_DENSITY = 'normal';
export const OVERLAY_DENSITY_LABELS = Object.freeze({ normal: 'Normal', wild: 'Wild' });

/** 'normal' | 'wild' (anything else: the default). */
export function normalizeOverlayDensity(value) {
  return OVERLAY_DENSITY_MODES.includes(value) ? value : DEFAULT_OVERLAY_DENSITY;
}

export const OVERLAY_DENSITY_PROFILES = Object.freeze({
  normal: Object.freeze({
    countWeights: Object.freeze([0.30, 0.45, 0.25]),
    noneChance: 0.05,
    blendChance: 0.75,
    underChance: 0.5,
    maskChance: 0.5,
    tintChance: 0.4,
    bendChance: 0.3,
    reRollBars: 0,
    preferDistinctRoles: true,
    gpuWeights: Object.freeze([0.65, 0.35]),
    gpuWithin: true,
  }),
  wild: Object.freeze({
    countWeights: Object.freeze([0, 0.20, 0.80]),
    noneChance: 0,
    blendChance: 1.0,
    underChance: 0.6,
    maskChance: 0.7,
    tintChance: 0.65,
    bendChance: 0.55,
    reRollBars: 8,
    preferDistinctRoles: true,
    gpuWeights: Object.freeze([0, 0.5, 0.5]),
    gpuWithin: false,
  }),
});

/** The profile for density `value` (normalized). */
export const overlayDensityProfile = (value) => OVERLAY_DENSITY_PROFILES[normalizeOverlayDensity(value)];

/** How many overlays (1 to 3) for a roll `roll` (0 to 1) under `weights`. */
export function overlayCountFor(weights, roll) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let left = roll * total;
  for (let index = 0; index < weights.length; index += 1) {
    left -= weights[index];
    if (left < 0) return index + 1;
  }
  return weights.length;
}
