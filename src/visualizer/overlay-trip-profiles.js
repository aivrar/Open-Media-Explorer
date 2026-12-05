/**
 * Which overlay settings the overlay trip (overlay-trip.js) may creep, and
 * how far: the overlays' share of the trip motion the scenes have
 * (trip-motion.js), chosen by hand after reading every one in
 * vendor/psychedelia/engine/overlays.js and overlay-patterns.js.
 *
 * A setting is here only when all of these hold (the phase 2 test checks
 * each against the catalog):
 *   - it has a plain float range [lo, hi] in its catalog row (overlay-catalog.js
 *     `ranges`), and it creeps inside that range only (the range the overlay
 *     was measured at its strongest in); or it is `style` on one of our own
 *     ornaments, which morphs by a cross-fade (overlay-patterns.js ornament);
 *   - it is not pinned (`row.pins`), not quality-limited
 *     (OVERLAY_QUALITY_LIMITS), not a pixel size the layer scales
 *     (overlaySizedParams), not a count, opacity, alpha, intensity, glow or
 *     strength (light, or shapes coming and going);
 *   - a speed only when the overlay integrates it (phase += dt x speed): a
 *     speed used as `time x speed` (or `age x speed`) jumps the picture when
 *     it changes (UNSAFE_OVERLAY_PARAMS). Our own patterns' speeds are
 *     integrated by overlay-phase.js advancePhase.
 *
 * Vendor reading (vendor/psychedelia/engine/overlays.js, as vendored):
 *   lasers      laser_speed: st.laserPhase += st.dt * P.laser_speed (778);
 *               laser_thickness: beam width only (794, 851)
 *   spotlights  spot_speed: st.spotPhase += st.dt * P.spot_speed (862)
 *   figures     figure_rotation: st.figurePhase += st.dt * ... (1971);
 *               figure_size: a size (1978)
 *   plexus      px_speed: step = st.dt * P.px_speed * 0.03 (1143);
 *               px_distance: link distance (1152)
 *   frame       frame_chase_speed: st.chasePhase += st.dt * ... (2158)
 *   fireworks   fw_size: burst radius (1049)
 *   sacred      sg_size: a size (1901); NOT sg_rotation: time * (1902)
 *   spectrum    spectrum_height: bar height (2404)
 *   laser_room  NOT lr_speed: integrated at 1192 but also time * P.lr_speed
 *               in its styles 1 and 2 (1299, 1321)
 *   hexgrid     NOT hx_scroll: time * P.hx_scroll (1656)
 *   rings       NOT ring_speed: b.age * P.ring_speed (2133)
 *   scanlines   NOT scanline_speed: time * P.scanline_speed (2360)
 *
 * Each profile: { params: { name: { depth, ratchet? } }, style?, spin? }.
 *   depth    how far each way, as a share of the range's span
 *   ratchet  a kick steps a held target on (trip-motion.js; { step, limit }
 *            as shares of the span): speeds surge with the beat, slewed
 *   style    the ornament's style morphs on phrases (cross-faded)
 *   spin     the pattern may turn and breathe (env.trip spin, twist,
 *            bloom): centred motifs only, never a field, frame or an
 *            anchored overlay
 */

/** Vendor rates used as `time *` or `age *` multipliers: never animated. */
export const UNSAFE_OVERLAY_PARAMS = Object.freeze(new Set([
  'hx_scroll', 'sg_rotation', 'ring_speed', 'lr_speed', 'scanline_speed',
]));

/** Names that are never creeping, whatever the overlay. */
export const OVERLAY_TRIP_FORBIDDEN = /(^|_)(count|opacity|alpha|intensity|glow|strength|flicker|flash|bars|density)(_|$)/i;

const SPEED = Object.freeze({ depth: 0.16, ratchet: Object.freeze({ step: 0.05, limit: 0.12 }) });
const SIZE = Object.freeze({ depth: 0.12 });
const p = (params, extra = {}) => Object.freeze({ params: Object.freeze(params), ...extra });
const motif = (extra = {}) => p({ size: SIZE, speed: SPEED }, { spin: true, ...extra });

export const OVERLAY_TRIP_PROFILES = Object.freeze({
  /* ---- Ours (overlay-patterns.js) ---- */
  petals: motif(),
  dot_spiral: motif(),
  starburst: motif(),
  harmonograph: motif(),
  orbits: motif(),
  chroma_mandala: motif(),
  flower_of_life: motif(),
  hypno_spirals: motif(),
  dreamcatcher: motif(),
  spiro_lace: motif(),
  lissajous_rings: motif(),
  floating_prisms: motif(),
  // Fields: they creep but do not turn (their edges would show).
  ribbons: p({ size: SIZE, speed: SPEED }),
  ripples: p({ size: SIZE, speed: SPEED }),
  fireflies: p({ size: SIZE, speed: SPEED }),
  stardust_trails: p({ size: SIZE, speed: SPEED }),
  // Its size is its count of rows (lines would come and go): speed only.
  contours: p({ speed: SPEED }),
  // Anchored to the screen: speed only, nothing turns.
  aurora_curtains: p({ speed: SPEED }),
  fractal_ferns: p({ speed: SPEED }),
  sonic_frame: p({ speed: SPEED }),
  // Ornaments: their style morphs on phrases too.
  sacred_filigree: motif({ style: true }),
  gothic_rosette: motif({ style: true }),
  infinity_scrolls: motif({ style: true }),
  mobius_ribbons: motif({ style: true }),
  // Anchored; its size sets the bays' spacing: speed and style only.
  temple_coffer: p({ speed: SPEED }, { style: true }),
  // Its size sets the ripples' pitch (a lattice): speed and style only.
  chrome_caustics: p({ speed: SPEED }, { style: true }),
  /* ---- Psychedelia (audited above) ---- */
  lasers: p({ laser_speed: SPEED, laser_thickness: Object.freeze({ depth: 0.1 }) }),
  spotlights: p({ spot_speed: SPEED }),
  figures: p({ figure_rotation: Object.freeze({ depth: 0.12 }), figure_size: SIZE }),
  plexus: p({ px_speed: SPEED, px_distance: Object.freeze({ depth: 0.1 }) }),
  frame: p({ frame_chase_speed: SPEED }),
  fireworks: p({ fw_size: SIZE }),
  sacred: p({ sg_size: SIZE }),
  spectrum: p({ spectrum_height: Object.freeze({ depth: 0.1 }) }),
});

/** Not here, and why (for the report and the tests). */
export const OVERLAY_TRIP_LEFT_OUT = Object.freeze({
  laser_room: 'lr_speed is also used as time * lr_speed (styles 1 and 2)',
  hexgrid: 'hx_scroll is time * hx_scroll; hx_size is the lattice',
  rings: 'ring_speed is age * ring_speed (every ring would jump)',
  scanlines: 'scanline_speed is time * scanline_speed',
  tri_grid: 'its size is the lattice; it fires on hits',
  beat_halos: 'fires on hits',
  color_strobe: 'fires on hits (its style is the pulse shape)',
});
