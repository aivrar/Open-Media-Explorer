/**
 * Settings of the Visualizer tab (modes/visualizer.js, visualizer/).
 *
 * Quality sets only how sharp the picture is (how many pixels it is drawn
 * with):
 *   scale      share of the tab's device pixels in each direction
 *   maxPixels  cap on width x height after scaling (big or high-DPI screens)
 * Frame rate is its own choice (15, 30 or 60 frames a second while sound is
 * playing). While nothing can be heard the picture moves on at
 * VISUALIZER_IDLE_FPS for VISUALIZER_IDLE_SECONDS, then holds still.
 * Brightness (30-100 %) dims the whole picture (the canvas's opacity over a
 * black backing, so it costs nothing per frame).
 *
 * All of them live in the settings object (`visualizerQuality`,
 * `visualizerFps`, `visualizerBrightness`, `visualizerScene`,
 * `visualizerShowFps`, `visualizerDebug`, `visualizerLooks`, and those of
 * normalizeVisualizerExtras: panel, shuffle, favourites, notice) inside the one
 * saved settings value
 * (worldmedia.settings.v1), like `tunerCardSize` and `soundMeter`. They are
 * not new storage or profile keys: every release since 0.1.0 keeps settings
 * fields it does not know (state.js normalizeSettings spreads the saved
 * object), so an older build leaves them alone and they come back on return.
 * This file is small on purpose: it is in the main bundle, the visualizer
 * itself (with its list of scenes) is loaded only when its tab is opened.
 */

export const VISUALIZER_QUALITY_LOW = 'low';
export const VISUALIZER_QUALITY_MEDIUM = 'medium';
export const VISUALIZER_QUALITY_HIGH = 'high';
export const VISUALIZER_QUALITIES = Object.freeze([
  VISUALIZER_QUALITY_LOW, VISUALIZER_QUALITY_MEDIUM, VISUALIZER_QUALITY_HIGH,
]);
export const DEFAULT_VISUALIZER_QUALITY = VISUALIZER_QUALITY_MEDIUM;
/** Very high: offered at the Balanced and High Processor use levels only
 *  (the Processor use extras). Every per-quality table uses High's
 *  row at Very high (tableQuality); only the pixel budget is larger. */
export const VISUALIZER_QUALITY_VERY_HIGH = 'very_high';
/** Every quality a setting may hold, lowest first. */
export const VISUALIZER_ALL_QUALITIES = Object.freeze([...VISUALIZER_QUALITIES, VISUALIZER_QUALITY_VERY_HIGH]);
/** Very high's picture: every device pixel, up to twice High's budget. */
export const VISUALIZER_VERY_HIGH_PRESET = Object.freeze({ label: 'Very high', scale: 1, maxPixels: 4800000 });
/** The measured frame-rate readout is off until turned on in the tab. */
export const DEFAULT_VISUALIZER_SHOW_FPS = false;
/** The developer strip (sound values the scenes get) is off unless asked for. */
export const DEFAULT_VISUALIZER_DEBUG = false;

export const VISUALIZER_PRESETS = Object.freeze({
  [VISUALIZER_QUALITY_LOW]: Object.freeze({ label: 'Low', scale: 0.5, maxPixels: 600000 }),
  [VISUALIZER_QUALITY_MEDIUM]: Object.freeze({ label: 'Medium', scale: 0.75, maxPixels: 1200000 }),
  [VISUALIZER_QUALITY_HIGH]: Object.freeze({ label: 'High', scale: 1, maxPixels: 2400000 }),
});

/** Frames a second while sound is playing. */
export const VISUALIZER_FRAME_RATES = Object.freeze([15, 30, 60]);
export const DEFAULT_VISUALIZER_FPS = 30;

/** Brightness in percent: the slider's range, step and starting value. */
export const VISUALIZER_BRIGHTNESS_MIN = 30;
export const VISUALIZER_BRIGHTNESS_MAX = 100;
export const VISUALIZER_BRIGHTNESS_STEP = 5;
export const DEFAULT_VISUALIZER_BRIGHTNESS = 100;

/** The scene shown first. The list of scenes is in the visualizer chunk
 *  (visualizer/scenes.js); here a saved id is only checked for its shape, so
 *  a scene a later build adds survives a trip through this one. */
export const DEFAULT_VISUALIZER_SCENE = 'plasma';
const SCENE_ID = /^[a-z][a-z0-9_]{0,47}$/;

/** Frames a second while paused, stopped, muted or silent. */
export const VISUALIZER_IDLE_FPS = 5;
/** How long a spell without sound keeps moving (seconds); after that the
 *  last picture is held and nothing is scheduled until sound comes back. */
export const VISUALIZER_IDLE_SECONDS = 20;

export function normalizeVisualizerQuality(value) {
  return VISUALIZER_ALL_QUALITIES.includes(value) ? value : DEFAULT_VISUALIZER_QUALITY;
}

/** The quality whose rows of the per-quality tables apply: High's at Very high. */
export function tableQuality(value) {
  const quality = normalizeVisualizerQuality(value);
  return quality === VISUALIZER_QUALITY_VERY_HIGH ? VISUALIZER_QUALITY_HIGH : quality;
}

export function visualizerPreset(value) {
  const quality = normalizeVisualizerQuality(value);
  return quality === VISUALIZER_QUALITY_VERY_HIGH ? VISUALIZER_VERY_HIGH_PRESET : VISUALIZER_PRESETS[quality];
}

/** 15, 30 or 60 (a number, or the same number as text from a form field). */
export function normalizeVisualizerFps(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return VISUALIZER_FRAME_RATES.includes(number) ? number : DEFAULT_VISUALIZER_FPS;
}

/** A whole percent from 30 to 100 (out of range: the nearest end; not a
 *  number: 100). */
export function normalizeVisualizerBrightness(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return DEFAULT_VISUALIZER_BRIGHTNESS;
  const whole = Math.round(number);
  return Math.min(VISUALIZER_BRIGHTNESS_MAX, Math.max(VISUALIZER_BRIGHTNESS_MIN, whole));
}

export function normalizeVisualizerScene(value) {
  return typeof value === 'string' && SCENE_ID.test(value) ? value : DEFAULT_VISUALIZER_SCENE;
}

/** Looks chosen by hand (`visualizerLooks`): { sceneId: look number }, kept
 *  only for scenes whose look differs from the one they start with. The
 *  scene's list of looks is in the visualizer chunk (visualizer/looks.js);
 *  here only the shape is checked, as for the scene id. */
export const VISUALIZER_LOOKS_MAX_SCENES = 128;
export const VISUALIZER_LOOK_MAX = 63;

export function normalizeVisualizerLooks(value) {
  const looks = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return looks;
  let count = 0;
  for (const [id, look] of Object.entries(value)) {
    if (count >= VISUALIZER_LOOKS_MAX_SCENES) break;
    if (!SCENE_ID.test(id) || !Number.isInteger(look) || look < 0 || look > VISUALIZER_LOOK_MAX) continue;
    looks[id] = look;
    count += 1;
  }
  return looks;
}

/** Favourites (`visualizerFavourites`): starred scene + look + post effects,
 *  oldest first, each a short string: "sceneId" for a scene without looks,
 *  else "sceneId:look", then "|fx+fx" when post effects were on (at most
 *  VISUALIZER_FX_MAX of them, in the chain's order), then "/ov+ov" when
 *  overlays were on (saved tokens, overlay-catalog.js overlayToken, in the
 *  table's order). Strings without effects or overlays (all from before they
 *  existed) stay as they are. At most
 *  VISUALIZER_FAVOURITES_MAX; visualizer/favourites.js makes room when a new
 *  one is starred. */
export const VISUALIZER_FAVOURITES_MAX = 128;
/** Most post effects on at once (visualizer/fx-shuffle.js FX_MAX_ACTIVE). */
export const VISUALIZER_FX_MAX = 3;
/** Most overlays at once (visualizer/overlay-catalog.js OVERLAY_MAX). */
export const VISUALIZER_OVERLAY_MAX = 3;
/** Most overlays in a favourite and in the set chosen by hand: the canvas
 *  ones and the GPU shader ones together (overlay-catalog.js
 *  OVERLAY_COMBINED_MAX). Release 0.1.12's own fields keep at most
 *  VISUALIZER_OVERLAY_MAX. */
export const VISUALIZER_FAVOURITE_OVERLAY_MAX = 6;
const FX_ID = '[a-z][a-z0-9_]{0,23}';
/** An overlay as saved: its id, then "~" and its blend-in when it has one
 *  (visualizer/overlay-catalog.js overlayToken). Only the shape is checked
 *  here: any letters after the "~" are kept, so a blend-in this build does
 *  not know (from a later one) costs only that blend-in, never the overlay
 *  set or the favourite: the Visualizer reads such an overlay as drawn
 *  plain, and drops an overlay whose id it does not have
 *  (overlay-catalog.js readOverlayToken, overlaysDrawnFor). */
const OVERLAY = '[a-z][a-z0-9_]{0,23}(?:~[a-z0-9]{1,8})?';
const favouritePattern = (overlay, most) => new RegExp(`^([a-z][a-z0-9_]{0,47})(?::([0-9]{1,2}))?(?:[|](${FX_ID}(?:[+]${FX_ID}){0,${VISUALIZER_FX_MAX - 1}}))?(?:[/](${overlay}(?:[+]${overlay}){0,${most - 1}}))?$`);
const FAVOURITE = favouritePattern(OVERLAY, VISUALIZER_FAVOURITE_OVERLAY_MAX);
const overlayIdOf = (token) => token.split('~')[0];

/** { scene, look, fx, overlays } of a favourite's string, or null (look:
 *  null for none; fx and overlays: [] for none; overlays as saved tokens).
 *  Favourites from before overlays (no "/" part) read as no overlays. */
export function parseVisualizerFavourite(value) {
  const match = typeof value === 'string' ? FAVOURITE.exec(value) : null;
  if (!match) return null;
  const look = match[2] === undefined ? null : Number(match[2]);
  if (look !== null && look > VISUALIZER_LOOK_MAX) return null;
  const fx = match[3] === undefined ? [] : match[3].split('+');
  if (new Set(fx).size !== fx.length) return null;
  const overlays = match[4] === undefined ? [] : match[4].split('+');
  if (new Set(overlays.map(overlayIdOf)).size !== overlays.length) return null;
  return {
    scene: match[1], look, fx, overlays,
  };
}

export function normalizeVisualizerFavourites(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (out.length >= VISUALIZER_FAVOURITES_MAX) break;
    if (parseVisualizerFavourite(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

/** Scene shuffle. `visualizerShuffle` is on or off (the overlay button);
 *  what it draws from, which scenes by cost and how often it changes are
 *  remembered apart, so turning it off and on keeps them. */
export const VISUALIZER_SHUFFLE_POOLS = Object.freeze(['all', 'favourites']);
export const VISUALIZER_SHUFFLE_COSTS = Object.freeze(['light', 'medium', 'all']);
export const DEFAULT_VISUALIZER_SHUFFLE_COST = 'medium'; // light and medium scenes
export const VISUALIZER_SHUFFLE_BARS = Object.freeze([2, 4, 8, 16, 32]);
export const DEFAULT_VISUALIZER_SHUFFLE_BARS = 16;

/** Post effects (visualizer/fx-chain.js). Off unless switched on; when on,
 *  shuffled by default, changing with the scene. */
export const VISUALIZER_FX_INTENSITIES = Object.freeze(['subtle', 'normal', 'strong']);
/** The overlay shuffle's densities (visualizer/overlay-density.js
 *  OVERLAY_DENSITY_MODES; kept here too: this file imports nothing). */
export const VISUALIZER_OVERLAY_DENSITIES = Object.freeze(['normal', 'wild']);
/** When the overlay shuffle changes them: with the scene (or every 8 bars in
 *  Wild), or every N bars. */
export const VISUALIZER_OVERLAY_TIMINGS = Object.freeze(['scene', 2, 4, 8, 16, 32]);
export const DEFAULT_VISUALIZER_OVERLAY_TIMING = 'scene';
/** 'scene' or 2 | 4 | 8 | 16 | 32 (number or numeric string; else 'scene'). */
export function normalizeVisualizerOverlayTiming(value) {
  if (value === 'scene') return 'scene';
  const bars = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof bars === 'number' && VISUALIZER_OVERLAY_TIMINGS.includes(bars) ? bars : DEFAULT_VISUALIZER_OVERLAY_TIMING;
}
/** How the overlay sheets move (visualizer/overlay-motion.js
 *  OVERLAY_MOTION_MODES; kept here too: this file imports nothing). Shuffle
 *  rolls a cinematic one at every new overlay set. */
export const VISUALIZER_OVERLAY_MOTIONS = Object.freeze(['gentle', 'zoom', 'orbit', 'roll', 'pulse']);
export const VISUALIZER_OVERLAY_MOTION_SHUFFLE = 'shuffle';
/** The overlays' Motion: Shuffle or one of VISUALIZER_OVERLAY_MOTIONS (else 'gentle'). */
export function normalizeVisualizerOverlayMotion(value) {
  return value === VISUALIZER_OVERLAY_MOTION_SHUFFLE || VISUALIZER_OVERLAY_MOTIONS.includes(value) ? value : 'gentle';
}
export const DEFAULT_VISUALIZER_FX_INTENSITY = 'normal';
/** When the FX shuffle changes them: with each scene, or every N bars. */
export const VISUALIZER_FX_TIMINGS = Object.freeze(['scene', 2, 4, 8, 16]);
export const DEFAULT_VISUALIZER_FX_TIMING = 'scene';

/** The post effects chosen by hand (ids, at most VISUALIZER_FX_MAX). */
export function normalizeVisualizerFxSet(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const id = new RegExp(`^${FX_ID}$`);
  for (const item of value) {
    if (out.length >= VISUALIZER_FX_MAX) break;
    if (typeof item === 'string' && id.test(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

/** The overlays chosen by hand (saved tokens, at most
 *  VISUALIZER_FAVOURITE_OVERLAY_MAX: canvas and GPU ones, one per overlay). */
export function normalizeVisualizerOverlaySet(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const token = new RegExp(`^${OVERLAY}$`);
  for (const item of value) {
    if (out.length >= VISUALIZER_FAVOURITE_OVERLAY_MAX) break;
    if (typeof item === 'string' && token.test(item) && !out.some((other) => overlayIdOf(other) === overlayIdOf(item))) out.push(item);
  }
  return out;
}

/** Saved overlay sets on their own (`visualizerOverlayFavourites`; overhaul
 *  phase 3, visualizer/overlay-favourites.js): each up to
 *  VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX saved tokens joined by "+" (one per
 *  overlay; any id and blend letters of the lenient shape kept, as for the
 *  overlay set), then "@" and the seed their settings are drawn from when
 *  there is one ("rings~su+petals@k3f9z1"). Oldest first, at most
 *  VISUALIZER_OVERLAY_FAVOURITES_MAX. New keys: older builds ignore them. */
export const VISUALIZER_OVERLAY_FAVOURITES_MAX = 64;
export const VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX = 6;
/** Where the overlay shuffle draws from: every overlay, or the saved sets. */
export const VISUALIZER_OVERLAY_POOLS = Object.freeze(['all', 'favourites']);
const OVERLAY_FAVOURITE = new RegExp(`^(${OVERLAY}(?:[+]${OVERLAY}){0,${VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX - 1}})(?:@([a-z0-9]{1,8}))?$`);

/** { tokens, seed } of a saved overlay set's string (seed: null for none),
 *  or null (empty, too many, an overlay twice, another shape). */
export function parseVisualizerOverlayFavourite(value) {
  const match = typeof value === 'string' ? OVERLAY_FAVOURITE.exec(value) : null;
  if (!match) return null;
  const tokens = match[1].split('+');
  if (new Set(tokens.map(overlayIdOf)).size !== tokens.length) return null;
  return { tokens, seed: match[2] === undefined ? null : match[2] };
}

/** The saved overlay sets: well-formed ones, no two alike, at most
 *  VISUALIZER_OVERLAY_FAVOURITES_MAX (the newest kept). */
export function normalizeVisualizerOverlayFavourites(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (parseVisualizerOverlayFavourite(item) && !out.includes(item)) out.push(item);
  }
  return out.length > VISUALIZER_OVERLAY_FAVOURITES_MAX ? out.slice(out.length - VISUALIZER_OVERLAY_FAVOURITES_MAX) : out;
}

/** Saved effect sets on their own (`visualizerFxFavourites`; effects phase 1,
 *  visualizer/fx-favourites.js): up to VISUALIZER_FX_FAVOURITE_IDS_MAX effect
 *  ids, sorted, joined by "+", then "@" and the seed their values are drawn
 *  from when there is one ("hue_wave+kaleido_spin@k3f9z1"). A seed can
 *  carry the mood of the original roll, such as "k3f9z1~calm". Any id of the
 *  shape is kept, so one from a later build survives a visit here. Oldest
 *  first, at most VISUALIZER_FX_FAVOURITES_MAX. */
export const VISUALIZER_FX_FAVOURITES_MAX = 64;
export const VISUALIZER_FX_FAVOURITE_IDS_MAX = 3;
/** Where the FX shuffle draws from: every effect, or the saved sets. */
export const VISUALIZER_FX_POOLS = Object.freeze(['all', 'favourites']);
/** How full the FX shuffle's sets are (visualizer/fx-density.js). */
export const VISUALIZER_FX_DENSITIES = Object.freeze(['normal', 'wild']);
const FX_FAVOURITE = new RegExp(`^(${FX_ID}(?:[+]${FX_ID}){0,${VISUALIZER_FX_FAVOURITE_IDS_MAX - 1}})(?:@([a-z0-9]{1,8}(?:~(?:calm|energetic))?))?$`);

/** { ids, seed } of a saved effect set's string (seed: null for none), or
 *  null (empty, too many, an effect twice, another shape). */
export function parseVisualizerFxFavourite(value) {
  const match = typeof value === 'string' ? FX_FAVOURITE.exec(value) : null;
  if (!match) return null;
  const ids = match[1].split('+');
  if (new Set(ids).size !== ids.length) return null;
  return { ids, seed: match[2] === undefined ? null : match[2] };
}

/** The saved effect sets: well-formed ones, no two alike, at most
 *  VISUALIZER_FX_FAVOURITES_MAX (the newest kept). */
export function normalizeVisualizerFxFavourites(value) {
  if (!Array.isArray(value)) return [];
  const bySet = new Map();
  for (const item of value) {
    const parsed = parseVisualizerFxFavourite(item);
    if (!parsed) continue;
    const key = parsed.ids.sort().join('+');
    if (bySet.get(key) === item) continue;
    bySet.delete(key);
    bySet.set(key, item);
  }
  return [...bySet.values()].slice(-VISUALIZER_FX_FAVOURITES_MAX);
}

/* ---- A visit to release 0.1.12 and back ----
   Release 0.1.12 reads `visualizerFavourites` and `visualizerOverlaySet`
   more strictly than this build. A blend-in letter other than a, s, m, o or
   d (Lighten "l" and Color "c" are newer) makes it drop the whole favourite,
   and that overlay of the set, the next time it saves any setting; an
   overlay it does not have (Ripples, Fireflies, Orbits) is taken out of a
   favourite when its Visualizer tab opens, which saves the changed list at
   once. So those two fields hold only what 0.1.12 reads as it is, and the
   whole of each is kept beside them in a field of its own, which 0.1.12
   keeps untouched (its normalizeSettings keeps every field it does not
   know; none of these is a storage or profile key):
     visualizerFavouritesAll   every favourite, in the user's order
     visualizerOverlaySetAll   the whole overlay set
   Here (normalizeVisualizerExtras, with no list of scenes or overlays)
   only the split is kept: the favourites field holds only those 0.1.12
   reads, and a newer one found in it goes to the copy. The two lists are
   put together by the Visualizer when it opens (visualizer/favourites.js
   favouritesFromSaved): 0.1.12's tab rewrites a favourite it reads into the
   form it draws (overlays in the table's order, a blend-in the scene or
   overlay does not allow left out, two that become the same merged), so
   they are compared in that form, which this build's tab gives every
   favourite 0.1.12 reads in the same way. The whole overlay set is used
   only while the field still holds the part of it this build wrote beside
   it, so a set chosen in 0.1.12 wins over the copy (0.1.12 does not
   rewrite the set when its tab opens). Extra glow
   (visualizerOverlayGlow) and drift (visualizerDrift) are plain switches
   that 0.1.12 keeps as they are, and the three newer overlays have no Style
   (visualizerOverlayStyles), so nothing else needs a copy. */

/** The overlays release 0.1.12 has (its overlay-catalog.js OVERLAY_IDS). */
const RELEASE_0_1_12_OVERLAY_IDS = Object.freeze(new Set([
  'lasers', 'spotlights', 'lightning', 'fireworks', 'laser_room', 'figures', 'rings', 'plexus', 'hexgrid', 'sacred',
  'frame', 'particles', 'bokeh', 'matrix', 'vignette', 'scanlines', 'cinematic', 'spectrum', 'petals', 'ribbons',
  'dot_spiral', 'contours', 'starburst', 'tri_grid', 'harmonograph', 'color_strobe',
]));
/** An overlay token as release 0.1.12 checks it (its five blend letters). */
const RELEASE_0_1_12_OVERLAY = '[a-z][a-z0-9_]{0,23}(?:~[asmod]u?[bk]?t?n?)?';
const RELEASE_0_1_12_TOKEN = new RegExp(`^${RELEASE_0_1_12_OVERLAY}$`);
// Release 0.1.12 reads at most three overlays in a favourite.
const RELEASE_0_1_12_FAVOURITE = favouritePattern(RELEASE_0_1_12_OVERLAY, 3);

/** Release 0.1.12 reads overlay token `token` as it is (its form, one of its
 *  overlays) and keeps it. */
export function olderReleaseReadsOverlay(token) {
  return typeof token === 'string' && RELEASE_0_1_12_TOKEN.test(token) && RELEASE_0_1_12_OVERLAY_IDS.has(overlayIdOf(token));
}

/** Release 0.1.12 keeps favourite `value` (its form, only its overlays and
 *  blend-ins). Its Visualizer tab may still rewrite it into the form it
 *  draws, which is the form this build's tab gives it too (the same scene,
 *  effect and overlay rules for everything 0.1.12 has). */
export function olderReleaseReadsFavourite(value) {
  const entry = parseVisualizerFavourite(value);
  return Boolean(entry) && RELEASE_0_1_12_FAVOURITE.test(value) && entry.overlays.every(olderReleaseReadsOverlay);
}

/** The two saved favourites fields, split (see above): `older`
 *  (visualizerFavourites) keeps only those 0.1.12 reads; `all`
 *  (visualizerFavouritesAll) is the copy, or `older` itself when there is
 *  none, with any newer favourite found in `older` added at its end (at
 *  most VISUALIZER_FAVOURITES_MAX, the oldest going). Nothing is taken off
 *  here: what 0.1.12 changed is worked out when the Visualizer opens. */
export function visualizerFavouriteFields(older, all) {
  const kept = normalizeVisualizerFavourites(older);
  const whole = Array.isArray(all) ? normalizeVisualizerFavourites(all) : kept.slice();
  for (const item of kept) {
    if (!olderReleaseReadsFavourite(item) && !whole.includes(item)) whole.push(item);
  }
  return {
    visualizerFavourites: kept.filter(olderReleaseReadsFavourite),
    visualizerFavouritesAll: whole.length > VISUALIZER_FAVOURITES_MAX ? whole.slice(whole.length - VISUALIZER_FAVOURITES_MAX) : whole,
  };
}

/** The whole overlay set from the two saved fields: `all`
 *  (visualizerOverlaySetAll) while `older` (visualizerOverlaySet) still
 *  holds the part of it 0.1.12 reads or is absent, else `older`. */
export function mergedVisualizerOverlaySet(older, all) {
  const kept = normalizeVisualizerOverlaySet(older);
  if (!Array.isArray(all)) return kept;
  const whole = normalizeVisualizerOverlaySet(all);
  if (!Array.isArray(older)) return whole;
  const part = olderReleaseOverlayPart(whole);
  return part.length === kept.length && part.every((token, index) => token === kept[index]) ? whole : kept;
}

/** The settings that save favourites `list` (the whole list, in order):
 *  the part 0.1.12 reads in its field, the whole list beside it. */
export function visualizerFavouritesToSave(list) {
  const all = normalizeVisualizerFavourites(list);
  return { visualizerFavourites: all.filter(olderReleaseReadsFavourite), visualizerFavouritesAll: all };
}

/** The settings that save the overlay set `set` (saved tokens): as for
 *  favourites. */
export function visualizerOverlaySetToSave(set) {
  const all = normalizeVisualizerOverlaySet(set);
  return { visualizerOverlaySet: olderReleaseOverlayPart(all), visualizerOverlaySetAll: all };
}

/** The part of overlay set `set` release 0.1.12 reads: its overlays, at most
 *  VISUALIZER_OVERLAY_MAX of them (the GPU ones are newer). */
function olderReleaseOverlayPart(set) {
  return set.filter(olderReleaseReadsOverlay).slice(0, VISUALIZER_OVERLAY_MAX);
}

/** Most overlays with a Style picked by hand that are kept, and the most
 *  styles an overlay may have. */
export const VISUALIZER_OVERLAY_STYLES_MAX = 32;
export const VISUALIZER_OVERLAY_STYLE_COUNT_MAX = 16;

/** The overlays' Style choices picked by hand: { overlay id: style index }.
 *  Anything else is dropped (a missing or unknown one reads as Any; the
 *  Visualizer also drops an index its overlay does not have). */
export function normalizeVisualizerOverlayStyles(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  let count = 0;
  for (const [id, style] of Object.entries(value)) {
    if (count >= VISUALIZER_OVERLAY_STYLES_MAX) break;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(id)) continue;
    if (!Number.isInteger(style) || style < 0 || style >= VISUALIZER_OVERLAY_STYLE_COUNT_MAX) continue;
    out[id] = style;
    count += 1;
  }
  return out;
}

/** The sections of the Visualizer's side panel, in its order. */
export const VISUALIZER_PANEL_SECTIONS = Object.freeze(['scene', 'clips', 'shuffle', 'fx', 'ov', 'model3d', 'picture']);

/** Clip Scenes (visualizer/clip-controller.js): short muted video clips drawn
 *  through a stylized shader in place of, or between, the scenes. Off
 *  ('scenes') by default, so nothing changes until it is chosen. */
export const VISUALIZER_CLIP_MODES = Object.freeze(['scenes', 'clips', 'mix', 'blend']);
/** Look, Framing and Blend may each be Shuffle: a fresh choice on every clip cut. */
export const VISUALIZER_CLIP_SHUFFLE = 'shuffle';
/** Blend mode: layer blend modes (as in a video editor) of the clip over the scene. */
export const VISUALIZER_CLIP_BLENDS = Object.freeze(['screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
export const VISUALIZER_CLIP_BLEND_CHOICES = Object.freeze([...VISUALIZER_CLIP_BLENDS, VISUALIZER_CLIP_SHUFFLE]);
export const DEFAULT_VISUALIZER_CLIP_BLEND = 'screen';
/** Blend looks saved by earlier releases, and what they become. */
const LEGACY_CLIP_BLENDS = Object.freeze({ alpha: 'normal', silhouette: 'multiply' });
/** Framing: Fill the window, Mirror fill (whole clip centered, the rest
 *  mirrored) or Fit the whole clip. */
export const VISUALIZER_CLIP_FITS = Object.freeze(['fill', 'mirror', 'fit']);
export const VISUALIZER_CLIP_FIT_CHOICES = Object.freeze([...VISUALIZER_CLIP_FITS, VISUALIZER_CLIP_SHUFFLE]);
export const DEFAULT_VISUALIZER_CLIP_FIT = 'fill';
export const VISUALIZER_CLIP_BLEND_MIN = 15;
export const VISUALIZER_CLIP_BLEND_MAX = 100;
export const VISUALIZER_CLIP_BLEND_STEP = 5;
export const DEFAULT_VISUALIZER_CLIP_BLEND_AMOUNT = 70;
/** A blend look (or Shuffle); older saved looks upgraded; else Screen. */
export function normalizeVisualizerClipBlend(value) {
  if (typeof value === 'string' && LEGACY_CLIP_BLENDS[value]) return LEGACY_CLIP_BLENDS[value];
  return VISUALIZER_CLIP_BLEND_CHOICES.includes(value) ? value : DEFAULT_VISUALIZER_CLIP_BLEND;
}
/** A framing (or Shuffle); else Fill. */
export function normalizeVisualizerClipFit(value) {
  return VISUALIZER_CLIP_FIT_CHOICES.includes(value) ? value : DEFAULT_VISUALIZER_CLIP_FIT;
}
/** A whole percent from 15 to 100 (out of range: the nearest end; not a
 *  number: 70). */
export function normalizeVisualizerClipBlendAmount(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return DEFAULT_VISUALIZER_CLIP_BLEND_AMOUNT;
  const whole = Math.round(number);
  return Math.min(VISUALIZER_CLIP_BLEND_MAX, Math.max(VISUALIZER_CLIP_BLEND_MIN, whole));
}
export const VISUALIZER_CLIP_STYLES = Object.freeze(['vivid', 'neon_edge', 'thermal', 'diff_glow', 'poster_crt', 'kaleido']);
export const VISUALIZER_CLIP_STYLE_CHOICES = Object.freeze([...VISUALIZER_CLIP_STYLES, VISUALIZER_CLIP_SHUFFLE]);
export const VISUALIZER_CLIP_SOURCES = Object.freeze(['all', 'internet-archive', 'nasa', 'wikimedia', 'peertube', 'computer']);
/** The sources "Search in" can toggle, and those on by default (PeerTube and
 *  Computer only when chosen). */
export const VISUALIZER_CLIP_SOURCE_IDS = Object.freeze(['internet-archive', 'nasa', 'wikimedia', 'peertube', 'computer']);
export const DEFAULT_VISUALIZER_CLIP_SOURCES = Object.freeze(['internet-archive', 'nasa', 'wikimedia']);
/** The sources searched: known ids, each once, in the canonical order, never
 *  none. Without a list, the single source saved by earlier releases
 *  (`legacySingle`: 'all' or one id) is used. */
export function normalizeVisualizerClipSources(value, legacySingle) {
  if (Array.isArray(value)) {
    const out = VISUALIZER_CLIP_SOURCE_IDS.filter((id) => value.includes(id));
    return out.length ? out : DEFAULT_VISUALIZER_CLIP_SOURCES.slice();
  }
  if (typeof legacySingle === 'string' && VISUALIZER_CLIP_SOURCE_IDS.includes(legacySingle)) return [legacySingle];
  return DEFAULT_VISUALIZER_CLIP_SOURCES.slice();
}
/** A look (or Shuffle); else Neon Edge. */
export function normalizeVisualizerClipStyle(value) {
  return VISUALIZER_CLIP_STYLE_CHOICES.includes(value) ? value : DEFAULT_VISUALIZER_CLIP_STYLE;
}
export const VISUALIZER_CLIP_POOLS = Object.freeze(['search', 'saved']);
export const VISUALIZER_CLIP_BARS = Object.freeze([2, 4, 8, 16, 32]);
export const VISUALIZER_CLIP_SAVED_MAX = 64;
export const VISUALIZER_CLIP_HIDDEN_MAX = 256;
export const DEFAULT_VISUALIZER_CLIP_MODE = 'scenes';
export const DEFAULT_VISUALIZER_CLIP_STYLE = 'neon_edge';
export const DEFAULT_VISUALIZER_CLIP_BARS = 16;
const CLIP_QUERY_MAX = 120;

/** A trimmed string of at most `most` characters, or '' (not a string,
 *  or longer than `most`). */
function boundedText(value, most) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length <= most ? text : '';
}

/** One saved clip ({ id, source, title, url, identifier, thumb }), or null. */
function normalizeClip(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = boundedText(value.id, 180);
  const source = typeof value.source === 'string' ? value.source : '';
  if (!id || source === 'all' || !VISUALIZER_CLIP_SOURCES.includes(source)) return null;
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 160) : '';
  const url = boundedText(value.url, 1024);
  if (url && !/^(https:\/\/|http:\/\/|\/api\/)/.test(url)) return null;
  return {
    id,
    source,
    title: title || id,
    url,
    identifier: boundedText(value.identifier, 200),
    thumb: boundedText(value.thumb, 1024),
  };
}

/** The curated clip list ("My Clips"): well-formed clips, each id once,
 *  oldest first, at most VISUALIZER_CLIP_SAVED_MAX. */
export function normalizeVisualizerClipSaved(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (out.length >= VISUALIZER_CLIP_SAVED_MAX) break;
    const clip = normalizeClip(item);
    if (!clip || seen.has(clip.id)) continue;
    seen.add(clip.id);
    out.push(clip);
  }
  return out;
}

/** Clip ids hidden by hand (never shown again): unique, at most
 *  VISUALIZER_CLIP_HIDDEN_MAX (the newest kept). */
export function normalizeVisualizerClipHidden(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const id = boundedText(item, 180);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.length > VISUALIZER_CLIP_HIDDEN_MAX ? out.slice(out.length - VISUALIZER_CLIP_HIDDEN_MAX) : out;
}

/** The side panel's folded sections: known ids, each once, in the panel's
 *  order. Anything else is dropped (none: every section open). */
export function normalizeVisualizerFolded(value) {
  if (!Array.isArray(value)) return [];
  return VISUALIZER_PANEL_SECTIONS.filter((id) => value.includes(id));
}

/** 3D Overlays (visualizer/model3d-controller.js): real 3D models drawn over
 *  the picture, spinning and morphing with the music. Off by default. */
export const VISUALIZER_3D_SHUFFLE = 'shuffle';
export const VISUALIZER_3D_SOURCES = Object.freeze(['builtin', 'internet-archive', 'wikimedia', 'polyhaven']);
export const DEFAULT_VISUALIZER_3D_SOURCES = Object.freeze(['builtin', 'internet-archive', 'wikimedia']);
export const VISUALIZER_3D_STYLES = Object.freeze([
  'chrome', 'wireframe', 'hologram', 'thermal', 'glass', 'synthwave', 'gold', 'xray', 'comic', 'plasma', 'original',
]);
export const VISUALIZER_3D_DANCES = Object.freeze([
  'flyby', 'deep_zoom', 'stage_sweep', 'bounce_stage', 'kaleido_ring', 'vortex_tunnel', 'trio_dance', 'swarm_flyby', 'meteor_shower', 'mirror_wave',
  'swoop', 'groove', 'orbit', 'helix', 'pendulum', 'twist', 'turntable',
]);
export const VISUALIZER_3D_MORPHS = Object.freeze(['pulse', 'wave', 'twist', 'crystal', 'morph', 'clean']);
export const VISUALIZER_3D_POOLS = Object.freeze(['search', 'saved']);
export const VISUALIZER_3D_BARS = Object.freeze([2, 4, 8, 16, 32]);
export const DEFAULT_VISUALIZER_3D_BARS = 16;
export const VISUALIZER_3D_OPACITY_MIN = 30;
export const VISUALIZER_3D_OPACITY_MAX = 100;
export const VISUALIZER_3D_OPACITY_STEP = 5;
export const DEFAULT_VISUALIZER_3D_OPACITY = 90;
export const VISUALIZER_3D_SAVED_MAX = 64;
export const VISUALIZER_3D_HIDDEN_MAX = 256;
const MODEL3D_QUERY_MAX = 120;
const MODEL3D_SAVED_SOURCES = Object.freeze([...VISUALIZER_3D_SOURCES]);
const MODEL3D_FORMATS = Object.freeze(['builtin', 'glb', 'stl']);

/** A choice from `list` or Shuffle; else `fallback`. */
function choiceOrShuffle(value, list, fallback) {
  return value === VISUALIZER_3D_SHUFFLE || list.includes(value) ? value : fallback;
}
/** The 3D sources searched: known ids, each once, in the canonical order, never none. */
export function normalizeVisualizer3dSources(value) {
  if (!Array.isArray(value)) return DEFAULT_VISUALIZER_3D_SOURCES.slice();
  const out = VISUALIZER_3D_SOURCES.filter((id) => value.includes(id));
  return out.length ? out : DEFAULT_VISUALIZER_3D_SOURCES.slice();
}
function boundedPercent(value, min, max, step, fallback) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return fallback;
  const snapped = Math.round(number / step) * step;
  return Math.min(max, Math.max(min, snapped));
}
/** The 3D model's strength: 30..100 percent in steps of 5 (else 90). */
export function normalizeVisualizer3dOpacity(value) {
  return boundedPercent(value, VISUALIZER_3D_OPACITY_MIN, VISUALIZER_3D_OPACITY_MAX, VISUALIZER_3D_OPACITY_STEP, DEFAULT_VISUALIZER_3D_OPACITY);
}
/** One saved 3D model ({ id, source, title, url, format, identifier }), or null. */
function normalizeModel3d(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = boundedText(value.id, 200);
  const source = typeof value.source === 'string' ? value.source : '';
  if (!id || !MODEL3D_SAVED_SOURCES.includes(source)) return null;
  const url = boundedText(value.url, 1024);
  if (url && !/^https:\/\//.test(url)) return null;
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, 160) : '';
  const format = MODEL3D_FORMATS.includes(value.format) ? value.format : (source === 'builtin' ? 'builtin' : 'glb');
  return {
    id, source, title: title || id, url, format, identifier: boundedText(value.identifier, 200),
  };
}
/** My 3D Models: well-formed, each id once, oldest first, at most 64. */
export function normalizeVisualizer3dSaved(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (out.length >= VISUALIZER_3D_SAVED_MAX) break;
    const model = normalizeModel3d(item);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    out.push(model);
  }
  return out;
}
/** 3D model ids hidden by hand: unique, at most 256 (the newest kept). */
export function normalizeVisualizer3dHidden(value) {
  if (!Array.isArray(value)) return [];
  const newest = new Set();
  for (let at = value.length - 1; at >= 0 && newest.size < VISUALIZER_3D_HIDDEN_MAX; at -= 1) {
    const id = boundedText(value[at], 200);
    if (id) newest.add(id);
  }
  return [...newest].reverse();
}
/** Every visualizer3d* setting, normalized (normalizeVisualizerExtras). */
function visualizer3dFields(value) {
  const bars = Number(value.visualizer3dBars);
  return {
    visualizer3dOn: value.visualizer3dOn === true,
    visualizer3dSources: normalizeVisualizer3dSources(value.visualizer3dSources),
    visualizer3dStyle: choiceOrShuffle(value.visualizer3dStyle, VISUALIZER_3D_STYLES, 'chrome'),
    visualizer3dDance: choiceOrShuffle(value.visualizer3dDance, VISUALIZER_3D_DANCES, 'shuffle'),
    visualizer3dMorph: choiceOrShuffle(value.visualizer3dMorph, VISUALIZER_3D_MORPHS, 'pulse'),
    visualizer3dPool: VISUALIZER_3D_POOLS.includes(value.visualizer3dPool) ? value.visualizer3dPool : 'search',
    visualizer3dBars: VISUALIZER_3D_BARS.includes(bars) ? bars : DEFAULT_VISUALIZER_3D_BARS,
    visualizer3dOpacity: normalizeVisualizer3dOpacity(value.visualizer3dOpacity),
    visualizer3dQuery: typeof value.visualizer3dQuery === 'string' ? value.visualizer3dQuery.trim().slice(0, MODEL3D_QUERY_MAX) : '',
    visualizer3dSaved: normalizeVisualizer3dSaved(value.visualizer3dSaved),
    visualizer3dHidden: normalizeVisualizer3dHidden(value.visualizer3dHidden),
  };
}

function normalizeFxTiming(value) {
  if (value === 'scene') return 'scene';
  const bars = Number(value);
  return VISUALIZER_FX_TIMINGS.includes(bars) ? bars : DEFAULT_VISUALIZER_FX_TIMING;
}

/** The Visualizer settings added with the side panel, shuffle, favourites
 *  and the photosensitivity notice, normalised from `source` (state.js
 *  spreads these into the settings object):
 *    visualizerPanelOpen      the side panel is open (default closed)
 *    visualizerShuffle        scene shuffle on (default off)
 *    visualizerShufflePool    'all' | 'favourites'
 *    visualizerShuffleCost    'light' | 'medium' (light and medium) | 'all'
 *    visualizerShuffleBars    2 | 4 | 8 | 16 | 32 bars between changes
 *    visualizerFavourites     see normalizeVisualizerFavourites; only the
 *                             ones release 0.1.12 reads as they are
 *    visualizerFavouritesAll  every favourite, in order, as this build
 *                             last saved them (with the field above:
 *                             visualizer/favourites.js favouritesFromSaved)
 *    visualizerNoticeSeen     the photosensitivity notice was accepted
 *    visualizerFx             post effects on (default off)
 *    visualizerFxShuffle      the FX shuffle picks them (default on)
 *    visualizerFxIntensity    'subtle' | 'normal' | 'strong'
 *    visualizerFxTiming       'scene' | 2 | 4 | 8 | 16 bars
 *    visualizerFxFlash        the global beat flash, limited (default off)
 *    visualizerFxSet          the effects chosen by hand (ids)
 *    visualizerFxFavourites   saved effect sets (see
 *                             normalizeVisualizerFxFavourites)
 *    visualizerFxPool         the FX shuffle draws from 'all' | 'favourites'
 *                             (the saved sets; default all)
 *    visualizerFxDensity      how full its sets are: 'normal' | 'wild'
 *                             (visualizer/fx-density.js; default normal)
 *    visualizerOverlays      overlays on (default off)
 *    visualizerOverlayShuffle the overlay shuffle picks them (default on)
 *    visualizerOverlayDensity how full its sets are: 'normal' | 'wild'
 *                             (visualizer/overlay-density.js; default normal)
 *    visualizerOverlayTiming  'scene' | 2 | 4 | 8 | 16 | 32 bars between sets
 *    visualizerOverlaySet     the overlays chosen by hand (saved tokens) that
 *                             release 0.1.12 reads as they are
 *    visualizerOverlaySetAll  the whole set chosen by hand
 *                             (mergedVisualizerOverlaySet)
 *    visualizerOverlayGlow    "Extra glow" on the overlays (default off)
 *    visualizerOverlayStyles  the overlays' Style picked by hand
 *                             ({ id: index }; none: Any)
 *    visualizerOverlayFavourites  saved overlay sets (see
 *                             normalizeVisualizerOverlayFavourites)
 *    visualizerOverlayPool    the overlay shuffle draws from 'all' |
 *                             'favourites' (the saved sets; default all)
 *    visualizerOverlayMotion  how the overlay sheets move: 'gentle' (default)
 *                             | 'zoom' | 'orbit' | 'roll' | 'pulse' | 'shuffle'
 *    visualizerDrift         slow drift of the scene's, the effects' and
 *                             the overlays' settings (drift.js,
 *                             overlay-drift.js; default on)
 *    visualizerFolded         the side panel's folded sections (default
 *                             none: every section open)
 *    visualizerClipMode       'scenes' (default) | 'clips' | 'mix' | 'blend'
 *    visualizerClipBlend      Blend mode's layer blend (VISUALIZER_CLIP_BLENDS
 *                             or 'shuffle'; 'alpha' and 'silhouette' upgraded)
 *    visualizerClipBlendAmount  Blend mode's clip strength, 15..100 percent
 *    visualizerClipStyle      the clips' look (VISUALIZER_CLIP_STYLES or 'shuffle')
 *    visualizerClipFit        the clips' framing (VISUALIZER_CLIP_FITS or
 *                             'shuffle', default 'fill')
 *    visualizerClipSources    the sources searched (normalizeVisualizerClipSources)
 *    visualizerClipSource     the same for earlier releases: the one source,
 *                             or 'all' (default)
 *    visualizerClipQuery      the last clip search (at most 120 characters)
 *    visualizerClipPool       'search' (Free-Flow) | 'saved' (My Clips)
 *    visualizerClipSaved      My Clips (normalizeVisualizerClipSaved)
 *    visualizerClipHidden     clip ids hidden by hand
 *    visualizerClipBars       2 | 4 | 8 | 16 | 32 bars between clips
 *    visualizer3d*            3D Overlays (visualizer3dFields): on, sources,
 *                             look, dance, morph, pool, bars, strength,
 *                             query, My 3D Models, hidden ids */
export function normalizeVisualizerExtras(source = {}) {
  const value = source || {};
  const bars = Number(value.visualizerShuffleBars);
  const clipBars = Number(value.visualizerClipBars);
  const favourites = visualizerFavouriteFields(value.visualizerFavourites, value.visualizerFavouritesAll);
  const overlaySet = visualizerOverlaySetToSave(mergedVisualizerOverlaySet(value.visualizerOverlaySet, value.visualizerOverlaySetAll));
  return {
    visualizerPanelOpen: value.visualizerPanelOpen === true,
    visualizerShuffle: value.visualizerShuffle === true,
    visualizerShufflePool: VISUALIZER_SHUFFLE_POOLS.includes(value.visualizerShufflePool) ? value.visualizerShufflePool : 'all',
    visualizerShuffleCost: VISUALIZER_SHUFFLE_COSTS.includes(value.visualizerShuffleCost)
      ? value.visualizerShuffleCost : DEFAULT_VISUALIZER_SHUFFLE_COST,
    visualizerShuffleBars: VISUALIZER_SHUFFLE_BARS.includes(bars) ? bars : DEFAULT_VISUALIZER_SHUFFLE_BARS,
    ...favourites,
    visualizerNoticeSeen: value.visualizerNoticeSeen === true,
    visualizerFx: value.visualizerFx === true,
    visualizerFxShuffle: value.visualizerFxShuffle !== false,
    visualizerFxIntensity: VISUALIZER_FX_INTENSITIES.includes(value.visualizerFxIntensity)
      ? value.visualizerFxIntensity : DEFAULT_VISUALIZER_FX_INTENSITY,
    visualizerFxTiming: normalizeFxTiming(value.visualizerFxTiming),
    visualizerFxFlash: value.visualizerFxFlash === true,
    visualizerFxSet: normalizeVisualizerFxSet(value.visualizerFxSet),
    visualizerFxFavourites: normalizeVisualizerFxFavourites(value.visualizerFxFavourites),
    visualizerFxPool: VISUALIZER_FX_POOLS.includes(value.visualizerFxPool) ? value.visualizerFxPool : 'all',
    visualizerFxDensity: VISUALIZER_FX_DENSITIES.includes(value.visualizerFxDensity) ? value.visualizerFxDensity : 'normal',
    visualizerOverlays: value.visualizerOverlays === true,
    visualizerOverlayShuffle: value.visualizerOverlayShuffle !== false,
    visualizerOverlayDensity: VISUALIZER_OVERLAY_DENSITIES.includes(value.visualizerOverlayDensity) ? value.visualizerOverlayDensity : 'normal',
    visualizerOverlayTiming: normalizeVisualizerOverlayTiming(value.visualizerOverlayTiming),
    ...overlaySet,
    visualizerOverlayGlow: value.visualizerOverlayGlow === true,
    visualizerOverlayStyles: normalizeVisualizerOverlayStyles(value.visualizerOverlayStyles),
    visualizerOverlayFavourites: normalizeVisualizerOverlayFavourites(value.visualizerOverlayFavourites),
    visualizerOverlayPool: VISUALIZER_OVERLAY_POOLS.includes(value.visualizerOverlayPool) ? value.visualizerOverlayPool : 'all',
    visualizerOverlayMotion: normalizeVisualizerOverlayMotion(value.visualizerOverlayMotion),
    // Only an explicit false turns it off.
    visualizerDrift: value.visualizerDrift !== false,
    visualizerColorTravel: value.visualizerColorTravel !== false,
    visualizerFolded: normalizeVisualizerFolded(value.visualizerFolded),
    visualizerClipMode: VISUALIZER_CLIP_MODES.includes(value.visualizerClipMode) ? value.visualizerClipMode : DEFAULT_VISUALIZER_CLIP_MODE,
    visualizerClipStyle: normalizeVisualizerClipStyle(value.visualizerClipStyle),
    visualizerClipSource: VISUALIZER_CLIP_SOURCES.includes(value.visualizerClipSource) ? value.visualizerClipSource : 'all',
    visualizerClipSources: normalizeVisualizerClipSources(value.visualizerClipSources, value.visualizerClipSource),
    visualizerClipQuery: typeof value.visualizerClipQuery === 'string' ? value.visualizerClipQuery.trim().slice(0, CLIP_QUERY_MAX) : '',
    visualizerClipPool: VISUALIZER_CLIP_POOLS.includes(value.visualizerClipPool) ? value.visualizerClipPool : 'search',
    visualizerClipSaved: normalizeVisualizerClipSaved(value.visualizerClipSaved),
    visualizerClipHidden: normalizeVisualizerClipHidden(value.visualizerClipHidden),
    visualizerClipBars: VISUALIZER_CLIP_BARS.includes(clipBars) ? clipBars : DEFAULT_VISUALIZER_CLIP_BARS,
    visualizerClipBlend: normalizeVisualizerClipBlend(value.visualizerClipBlend),
    visualizerClipBlendAmount: normalizeVisualizerClipBlendAmount(value.visualizerClipBlendAmount),
    visualizerClipFit: normalizeVisualizerClipFit(value.visualizerClipFit),
    ...visualizer3dFields(value),
  };
}
