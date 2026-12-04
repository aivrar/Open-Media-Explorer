/**
 * Curated creep profiles: which shape sliders of a scene may breathe on their
 * own while trip motion is on, how far, and in which closed orbits. Pure data
 * in trip-motion.js's vocabulary; nothing here draws or moves anything.
 *
 *   creep         { param: { depth, lo, hi } }  depth is each way as a share of
 *                 the param's span; lo and hi are the verified range of the
 *                 param (the scene's own def wins when it lists the param).
 *   orbits        [[paramA, paramB, depthA, depthB, rate]]  a closed orbit: A
 *                 follows depthA x span x cos(phase), B follows depthB x span
 *                 x sin(phase), the phase turning `rate` times in 32 bars, so
 *                 the pair returns to where it began and never runs away.
 *   ratchet       { param: { step, limit } }  a persistent beat step, as in
 *                 trip-motion.js (limit and step are shares of the span).
 *   gestures      [{ type: 'flight' }] or [{ type: 'power', cycle }] as in
 *                 trip-motion.js, or [{ type: 'select', param, cycle }]: the
 *                 phrase steps a select param through `cycle` under a dissolve.
 *   gestureEvery  [fewest, most] phrases between gestures.
 *
 * Safety rules, all pinned by tests/visualizer-phase4-own.test.js:
 *   - only plain float params the scene lists (never int or select ones, which
 *     a continuous creep cannot move; selects only through a gesture);
 *   - never a lattice period (spacing, bay_length, cell_size, crowd_spacing,
 *     grid_size) and never anything that sets light: brightness, exposure,
 *     glow, fog, contrast, saturation;
 *   - depth at most 0.15 a side (0.4 for the flame's blend, CREEP_WIDE), and
 *     at most 0.12 for the flights whose shape params are flash-sensitive
 *     (folded box, DIFS tunnel).
 */

const c = (depth, lo = null, hi = null) => ({ depth, lo, hi });
const FLIGHT = Object.freeze([{ type: 'flight' }]);

/** Flash-sensitive flights: no creep deeper than this share of a span. */
export const CREEP_FLIGHT_DEPTH_MAX = 0.12;
/** Any other creep or orbit: no deeper than this share of a span. */
export const CREEP_DEPTH_MAX = 0.15;
/** Scenes whose named param may creep wider (a share of its span a side). */
export const CREEP_WIDE = Object.freeze({ fractal_flame: Object.freeze(['blend']) });
/** Params no curated creep may name, whatever the scene. */
export const CREEP_FORBIDDEN = /(^|_)(spacing|bay_length|cell_size|crowd_spacing|grid_size|brightness|exposure|glow|fog|contrast|saturation|lattice)(_|$)/i;

const profile = (parts) => Object.freeze({
  creep: Object.freeze(parts.creep || {}),
  orbits: Object.freeze((parts.orbits || []).map((row) => Object.freeze(row))),
  ratchet: Object.freeze(parts.ratchet || {}),
  gestures: Object.freeze(parts.gestures || []),
  gestureEvery: Object.freeze(parts.gestureEvery || [1, 2]),
});

export const CREEP_PROFILES = Object.freeze({
  // ---- The scenes named by the user -------------------------------------
  // symmetry is an int param: it cannot creep, so the flame breathes its
  // blend and zoom in a closed orbit and steps its variation on a phrase.
  fractal_flame: profile({
    creep: { blend: c(0.35, 0, 1), zoom: c(0.05, 0.5, 4) },
    orbits: [['blend', 'zoom', 0.35, 0.05, 1]],
    gestures: [{ type: 'select', param: 'variation', cycle: [2, 0, 1, 3, 4, 5, 6, 7] }],
    gestureEvery: [1, 2],
  }),
  folded_box_variants_flight: profile({
    creep: {
      fold_rotation: c(0.1, -2, 2), surf_amp: c(0.1, 0, 1.8), scale_pulse: c(0.1, 0, 1.8),
      surf_motion: c(0.1, 0, 1.8), bulb_mix: c(0.1, 0, 1.5),
    },
    orbits: [['fold_rotation', 'surf_amp', 0.1, 0.08, 0.5], ['scale_pulse', 'bulb_mix', 0.08, 0.1, 1]],
    gestures: FLIGHT,
  }),
  difs_tunnel_flight: profile({
    creep: { twist: c(0.1, -2, 2), fold_bias: c(0.1, -0.9, 0.9), structure_pulse: c(0.1, 0, 1.8) },
    orbits: [['twist', 'fold_bias', 0.1, 0.1, 0.5]],
    gestures: FLIGHT,
  }),
  // orbit_radius is the real Julia shape slider; the two speeds are left to
  // trip-motion's clock-scaled check, which keeps a moving speed from
  // spinning the picture.
  julia: profile({
    creep: { orbit_radius: c(0.12, 0.1, 1.2), morph_speed: c(0.05, 0.05, 2), color_speed: c(0.05, 0, 8) },
    orbits: [['orbit_radius', 'morph_speed', 0.12, 0.05, 0.5]],
  }),
  // The dive helper multiplies the accumulated clock by zoom_speed.
  mandelbrot: profile({ creep: { color_speed: c(0.05, 0, 8) } }),
  mandelbrot_deep: profile({ creep: { stripe_density: c(0.06, 1, 20), color_speed: c(0.05, 0, 8) } }),
  burning_ship: profile({ creep: { color_speed: c(0.05, 0, 8) } }),
  tricorn: profile({
    creep: { color_speed: c(0.05, 0, 8) },
    gestures: [{ type: 'power', cycle: [2, 3, 4, 5] }],
  }),
  multibrot: profile({
    // Morphing changes the effective power continuously and disables the
    // boundary table. Leave it at the selected look's value.
    gestures: [{ type: 'power', cycle: [3, 4, 5, 2] }],
  }),
  kleinian: profile({
    creep: { param_a: c(0.08, 1.5, 2.5), param_b: c(0.08, 0, 2) },
    orbits: [['param_a', 'param_b', 0.08, 0.08, 0.5]],
  }),
  mandelbulb_flight: profile({
    creep: {
      motion_phase: c(0.12, 0, 1), roll: c(0.12, -1.5, 1.5), orbit_radius: c(0.06, 0.2, 5),
      structure_pulse: c(0.12, 0, 1.5), polar_anim: c(0.12, 0, 1.5),
    },
    orbits: [['polar_anim', 'structure_pulse', 0.12, 0.12, 1]],
    ratchet: { motion_phase: { step: 0.04, limit: 0.3 } },
    gestures: FLIGHT,
  }),
  mandelbulb_slice: profile({
    creep: { slice_z: c(0.08, -1.5, 1.5), zoom: c(0.04, 0.5, 5) },
    ratchet: { slice_z: { step: 0.012, limit: 0.037 } },
  }),
  menger_citadel: profile({
    creep: { sway: c(0.1), bank: c(0.1), hue_shift: c(0.1), color_phase: c(0.1), avenue: c(0.06) },
  }),
  recursive_cathedral: profile({ creep: { sway: c(0.1), bank: c(0.1), color_phase: c(0.1), hue_shift: c(0.1) } }),
  crystal_geode: profile({ creep: { sway: c(0.1), bank: c(0.1), color_phase: c(0.1), hue_shift: c(0.1) } }),
  robot_foundry: profile({ creep: { sway: c(0.1), bank: c(0.1), color_phase: c(0.1), hue_shift: c(0.1) } }),

  // ---- Broad 2D shape sliders: closed orbits and single creeps ------------
  plasma: profile({ creep: { scale: c(0.1, 1, 20) } }),
  voronoi: profile({ creep: { border_width: c(0.15, 0, 0.15) } }),
  metaballs: profile({ creep: { size: c(0.1, 0.02, 0.2) } }),
  moire: profile({ creep: { ring_width: c(0.12, 0.5, 10) } }),
  rotozoom: profile({ creep: { scale: c(0.1, 1, 20) } }),
  waves: profile({
    creep: { amplitude: c(0.1, 0.01, 0.3), frequency: c(0.08, 1, 20) },
    orbits: [['amplitude', 'frequency', 0.1, 0.08, 1]],
  }),
  perlin: profile({ creep: { scale: c(0.08, 0.5, 10) } }),
  domainwarp: profile({
    creep: { warp_strength: c(0.1, 0.5, 5), scale: c(0.08, 0.5, 5) },
    orbits: [['warp_strength', 'scale', 0.1, 0.08, 1]],
  }),
  newton: profile({
    creep: { motion: c(0.12, 0, 1.5), distort: c(0.12, 0, 1.5) },
    orbits: [['motion', 'distort', 0.12, 0.12, 1]],
  }),
  phoenix: profile({
    creep: { c_real: c(0.04, -1, 1), c_imag: c(0.04, -1, 1), p_real: c(0.08, -1, 1), p_imag: c(0.08, -1, 1) },
    orbits: [['c_real', 'c_imag', 0.04, 0.04, 0.5], ['p_real', 'p_imag', 0.08, 0.08, 1]],
  }),
  nova: profile({
    creep: { relax_r: c(0.06, 0.1, 3), relax_i: c(0.1, -1, 1), seed_r: c(0.06, -2, 2), seed_i: c(0.06, -2, 2) },
    orbits: [['relax_r', 'relax_i', 0.06, 0.1, 1], ['seed_r', 'seed_i', 0.06, 0.06, 0.5]],
  }),
  lyapunov: profile({
    creep: { center_x: c(0.04, 0, 4), center_y: c(0.04, 0, 4) },
    orbits: [['center_x', 'center_y', 0.04, 0.04, 0.5]],
  }),
  orbit_trap: profile({
    creep: { trap_size: c(0.12, 0.01, 2), julia_r: c(0.1, -1.5, 1.5), julia_i: c(0.1, -1.5, 1.5) },
    orbits: [['julia_r', 'julia_i', 0.1, 0.1, 1]],
  }),
  sierpinski: profile({ creep: { level_shift: c(0.1, 0, 0.5) } }),
  kaleidoscope: profile({
    creep: { chamber: c(0.1, 0.15, 1.5), complexity: c(0.1, 1, 5), zoom: c(0.06, 0.5, 5) },
    orbits: [['chamber', 'complexity', 0.1, 0.1, 1]],
  }),
  droste: profile({ creep: { rotation: c(0.1, 0, 3) } }),
  water_ripple: profile({
    creep: { refraction: c(0.1, 0, 0.2), damping: c(0.08, 0.5, 5) },
    orbits: [['refraction', 'damping', 0.1, 0.08, 1]],
  }),
  tunnel: profile({
    creep: { twist: c(0.1, 0, 5), wobble: c(0.1, 0, 2), color_shift: c(0.1, 0, 2) },
    orbits: [['twist', 'wobble', 0.1, 0.1, 1]],
  }),
  hyperbolic_tiling: profile({ creep: { line_width: c(0.08, 0, 3) } }),
  islamic_stars: profile({
    creep: { angle: c(0.1, 20, 80), breathe: c(0.15, 0, 1) },
    orbits: [['angle', 'breathe', 0.1, 0.15, 1]],
  }),
  quasicrystal: profile({ creep: { frequency: c(0.06, 2, 60) } }),
  op_art: profile({
    creep: { amplitude: c(0.1, 0, 2), density: c(0.05, 4, 60) },
    orbits: [['amplitude', 'density', 0.1, 0.05, 1]],
  }),
  swirl: profile({
    creep: { twist: c(0.1, 1, 20), radius: c(0.1, 0.2, 2) },
    orbits: [['twist', 'radius', 0.1, 0.1, 1]],
  }),
  polar_spiral: profile({
    creep: { twist: c(0.1, 1, 20), zoom: c(0.1, 0, 3) },
    orbits: [['twist', 'zoom', 0.1, 0.1, 1]],
  }),
});

/** The curated creep plan for a scene id, or null. */
export function creepProfileFor(sceneId) {
  return Object.hasOwn(CREEP_PROFILES, sceneId) ? CREEP_PROFILES[sceneId] : null;
}
