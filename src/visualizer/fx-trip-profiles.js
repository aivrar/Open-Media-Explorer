/**
 * The effects' trip profiles (effects phase 4): which float params of each
 * post effect (fx-catalog.js FX_TABLE) creep slowly over the bars, so a set
 * keeps evolving between shuffles instead of holding the values it was
 * drawn with. fx-trip.js runs them through trip-motion.js (the same
 * velocity budget as the scenes and overlays: 0.045 of a param's span a
 * second at most).
 *
 * Every param here was checked against the effect's shader (own-fx.js and
 * Psychedelia's engine/post-fx-library.js) and is:
 *   - a plain float range of its row ([lo, hi]: no 'int', 'signed', pick or
 *     Strength range), so it creeps inside the range the shuffle draws it
 *     from at every Strength
 *   - not light: no brightness, gain, glow, contrast, gamma, threshold,
 *     decay or feedback persistence, mix, amount or strength (reactor.js
 *     LIGHT_PARAM and FX_TRIP_FORBIDDEN_PARAMS below); no saturation either
 *     (creep-profiles.js CREEP_FORBIDDEN)
 *   - not a rate: never multiplied by u_time (reactor.js clockScaled), no
 *     speed, spin, cycle or rotation (RATE_PARAM); the tempo clock
 *     (fx-clock.js) already speeds the smooth passes up without a jump
 *   - not one the effect's links push or slow drift moves (fx-catalog.js
 *     `links`, of which drift.js fxDriftPlan takes its params): nothing is
 *     driven twice
 *   - not a hue, a palette offset, a trigger's interval or a mosaic's cell
 *     (a change flips many pixels at once)
 *
 * Effects left out on purpose (beyond those with nothing eligible):
 * halftone (rotating its dot grid sweeps the dots across the screen),
 * datamosh and palette_map (flash-sensitive; their links and drift move
 * them enough), oil_paint (its only free float is saturation).
 *
 * depth: the creep each way as a share of the param's span at a drift
 * depth of 1 (trip-motion.js).
 */

/** Never crept, whatever a profile says: light, mixes and amounts,
 *  persistence, thresholds, rates, counts, choices and hues. */
export const FX_TRIP_FORBIDDEN_PARAMS = /(glow|bright|exposure|intensity|light|flash|gain|gamma|contrast|shine|sparkle|strobe|opacity|alpha|fade|vignette|bloom|shimmer|white|black|mix|amount|strength|persist|decay|lag|threshold|speed|rate|spin|cycle|rotation|drift|time|interval|sync|mode|count|segments|levels|palette|pick|hue|tint|offset|saturation|noise|static|blocks|scanline|cell|size|pixel|quality|fps)/i;

const d = (depth) => Object.freeze({ depth });
const p = (params) => Object.freeze({ params: Object.freeze(params) });

/** id -> { params: { name: { depth } } } */
export const FX_TRIP_PROFILES = Object.freeze({
  // Native passes (own-fx.js)
  hue_wave: p({ waves: d(0.12) }),
  prism_split: p({ angle: d(0.15) }),
  kaleido_spin: p({ zoom: d(0.12) }),
  hyperbolic_warp: p({ zoom: d(0.12) }),
  spiral_echo: p({ twist: d(0.08) }),
  spiral_current: p({ pitch: d(0.12) }),
  // Effects phase 5 (own-fx-extra.js). Tempo Ripple's rings only: its depth
  // is a JUMP_PARAM name and its spread is linked. Chroma Ghost has nothing
  // eligible (persistence, a drift rate and a hue turn).
  tempo_ripple: p({ rings: d(0.1) }),
  // Distort
  mirror: p({ zoom: d(0.12) }),
  swirl: p({ radius: d(0.12), wobble: d(0.15) }),
  wave: p({ frequency: d(0.1), turbulence: d(0.15) }),
  fisheye: p({ radius: d(0.12) }),
  shockwave: p({ width: d(0.15), chroma: d(0.15) }),
  pixelate: p({ gap: d(0.12) }),
  heat_haze: p({ scale: d(0.12) }),
  // Feedback
  trails: p({ rotate: d(0.08) }),
  rgb_echo: p({ twist: d(0.08) }),
  slit_scan: p({ slit: d(0.15), width: d(0.12) }),
  // Colour
  color_grade: p({ temperature: d(0.1) }),
  color_wash: p({ scale: d(0.12) }),
  // Stylize
  led_wall: p({ roundness: d(0.15), gap: d(0.1) }),
  relief: p({ spread: d(0.12) }),
  holo_foil: p({ tilt: d(0.15) }),
  stained_glass: p({ jitter: d(0.1), ripple: d(0.15) }),
  // Glow & Blur
  tilt_shift: p({ focus: d(0.12), width: d(0.12) }),
  // Lens & Retro
  chromatic: p({ falloff: d(0.12), angle: d(0.15) }),
  glitch: p({ rgb_shift: d(0.12) }),
  vhs: p({ jitter: d(0.12), bleed: d(0.12) }),
  grain: p({ colored: d(0.15) }),
});
