/**
 * Turn chroma around the luminance axis in linear light and scale it
 * toward grey to fit the RGB gamut before encoding back to sRGB.
 * A gentle hue sweep follows the drift clock while music has a clear tempo.
 * While music plays the colour dance (color-dance.js) turns the hues on
 * further, one way, with a small counter-turn between bright and dark
 * pixels; at the same luminance, so it changes no pixel's brightness.
 *
 * The tone (tone.js) leans the sweep's middle by at most COLOUR_TONE_NUDGE
 * (about 3 degrees), following it by COLOUR_TONE_RATE a bar: a bright,
 * light sound (toneHueLean, the shuffle's own reading of the tone) turns it
 * the warm way, where blues lean violet and magentas lean red (their red
 * rises), a dark, bass-heavy one the cool way (blues lean teal). A turn
 * moves every hue together, so this is a lean of the whole palette, never
 * a recolor; no tone, no lean.
 */

import { LOOK_ADJUSTED, LOOKS_LEFT_OUT, PRESETS_LEFT_OUT } from './looks.js';
import { LINEAR_COLOUR_GLSL } from './shader-math.js';
import { DRIFT_WRAP_BARS } from './drift.js';
import { HELD_SCENES } from './scenes.js';
import { toneDarkness } from './shuffle.js';

export const COLOUR_TRAVEL_RELEASED = true;
/** Bars for one full sweep of the hues. */
export const COLOUR_TRAVEL_BARS_PER_TURN = 64;
/** Maximum hue displacement in radians (about 20 degrees). */
export const COLOUR_TRAVEL_SPAN = 0.35;
/** The most the tone leans the sweep's middle (radians, about 3 degrees),
 *  and how fast the lean follows the tone (radians a bar). */
export const COLOUR_TONE_NUDGE = 0.05;
export const COLOUR_TONE_RATE = 0.01;

/** The tone's lean, -1 (dark, bass-heavy: cool) to 1 (bright: warm), as
 *  the shuffle reads it (shuffle.js toneWeight); 0 without a ready tone. */
export function toneHueLean(tone) {
  if (!tone || !tone.ready) return 0;
  const swell = Number.isFinite(tone.swell) ? tone.swell : 0.5;
  const lean = 1 - 2 * toneDarkness(tone) + (swell - 0.5) * 0.3;
  return Number.isFinite(lean) ? Math.max(-1, Math.min(1, lean)) : 0;
}
export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);

/** The colour dance's counter-turn (radians): bright and dark pixels turn
 *  this much further each way, at their own luminance. */
export const COLOUR_DANCE_COUNTER = 0.22;

/** The same turn in GLSL (for the pass). colourDance adds the colour dance
 *  (color-dance.js): `dance` = (hue phase in turns, amount 0..1, counter).
 *  The danced colour is mixed in by the amount in linear light, where both
 *  colours have the pixel's luminance, so the mix has it too. */
export const COLOUR_TRAVEL_GLSL = `
${LINEAR_COLOUR_GLSL}
vec3 colourTravel(vec3 c, float angle) {
    return linearToSrgb(rotateChroma(srgbToLinear(c), angle));
}
vec3 colourDance(vec3 c, float angle, vec3 dance) {
    vec3 linear = srgbToLinear(c);
    vec3 base = rotateChroma(linear, angle);
    float amount = clamp(dance.y, 0.0, 1.0);
    if (amount <= 0.0) return linearToSrgb(base);
    float y = dot(linear, w);
    float turn = angle + 6.2831853 * dance.x + dance.z * (2.0 * sqrt(y) - 1.0);
    return linearToSrgb(mix(base, rotateChroma(linear, turn), amount));
}
`;

const NORM = Math.hypot(...LUMA);
const N = LUMA.map((v) => v / NORM);

function fromSrgb(value) {
  const c = Math.max(0, Math.min(1, value));
  return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function toSrgb(value) {
  const c = Math.max(0, Math.min(1, value));
  return c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** The turn on the CPU, as the shader does it: sRGB (0..1) turned by
 *  `angle` (radians), luminance kept. Into `out` when given. */
export function colourTravel(c, angle, out = [0, 0, 0]) {
  const r = fromSrgb(c[0]);
  const g = fromSrgb(c[1]);
  const b = fromSrgb(c[2]);
  const y = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
  const d0 = r - y;
  const d1 = g - y;
  const d2 = b - y;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // n x d
  const x0 = N[1] * d2 - N[2] * d1;
  const x1 = N[2] * d0 - N[0] * d2;
  const x2 = N[0] * d1 - N[1] * d0;
  const t = [d0 * cos + x0 * sin, d1 * cos + x1 * sin, d2 * cos + x2 * sin];
  let s = 1;
  for (const ti of t) {
    if (ti > 1e-6) s = Math.min(s, (1 - y) / ti);
    else if (ti < -1e-6) s = Math.min(s, y / -ti);
  }
  s = Math.max(0, s);
  out[0] = toSrgb(y + t[0] * s);
  out[1] = toSrgb(y + t[1] * s);
  out[2] = toSrgb(y + t[2] * s);
  return out;
}

function turnLinear(r, g, b, y, angle) {
  const d0 = r - y;
  const d1 = g - y;
  const d2 = b - y;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const t = [
    d0 * cos + (N[1] * d2 - N[2] * d1) * sin,
    d1 * cos + (N[2] * d0 - N[0] * d2) * sin,
    d2 * cos + (N[0] * d1 - N[1] * d0) * sin,
  ];
  let s = 1;
  for (const ti of t) {
    if (ti > 1e-6) s = Math.min(s, (1 - y) / ti);
    else if (ti < -1e-6) s = Math.min(s, y / -ti);
  }
  s = Math.max(0, s);
  return t.map((ti) => Math.max(0, Math.min(1, y + ti * s)));
}

/** colourDance on the CPU, as the shader does it: sRGB `c` turned by
 *  `angle` and the dance (`dance` = [hue phase turns, amount, counter]),
 *  luminance kept. */
export function colourDance(c, angle, dance = [0, 0, COLOUR_DANCE_COUNTER], out = [0, 0, 0]) {
  const r = fromSrgb(c[0]);
  const g = fromSrgb(c[1]);
  const b = fromSrgb(c[2]);
  const y = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
  const base = turnLinear(r, g, b, y, angle);
  const amount = Math.max(0, Math.min(1, Number(dance?.[1]) || 0));
  let lin = base;
  if (amount > 0) {
    const turn = angle + 2 * Math.PI * (Number(dance[0]) || 0) + (Number(dance[2]) || 0) * (2 * Math.sqrt(y) - 1);
    const danced = turnLinear(r, g, b, y, turn);
    lin = base.map((v, k) => v + (danced[k] - v) * amount);
  }
  out[0] = toSrgb(lin[0]);
  out[1] = toSrgb(lin[1]);
  out[2] = toSrgb(lin[2]);
  return out;
}

/** Whether scene `entry` (scenes.js shape) may travel. */
export function colourTravelAllowed(entry) {
  if (!entry?.id) return false;
  const id = entry.id;
  if (entry.fxNone) return false;
  if (Object.hasOwn(HELD_SCENES, id)) return false;
  if (Object.hasOwn(LOOK_ADJUSTED, id) || Object.hasOwn(LOOKS_LEFT_OUT, id) || Object.hasOwn(PRESETS_LEFT_OUT, id)) return false;
  return true;
}

/** The angle from the drift clock's bars: step(bars) each drawn frame
 *  returns the angle (radians); a wrap of the clock is followed through. */
export function createColourTravel({ barsPerTurn = COLOUR_TRAVEL_BARS_PER_TURN, wrapBars = DRIFT_WRAP_BARS } = {}) {
  let lastBars = Number.NaN;
  let turns = 0;
  let direction = 1;
  let nudgeBars = 0;
  let toneTurn = 0; // the tone's lean of the sweep's middle (radians)
  return {
    get angle() { return COLOUR_TRAVEL_SPAN * Math.sin(2 * Math.PI * turns) + toneTurn; },
    /** The tone's lean now (radians, within +-COLOUR_TONE_NUDGE). */
    get toneTurn() { return toneTurn; },
    nudge() { nudgeBars = 2; },
    flipDirection() { direction = -direction; },
    step(bars, playing = true, tone = null) {
      if (!Number.isFinite(bars)) return this.angle;
      if (playing && Number.isFinite(lastBars)) {
        let delta = bars - lastBars;
        if (delta < -wrapBars / 2) delta += wrapBars; // the clock wrapped
        if (delta > 0 && delta < wrapBars / 2) {
          const boosted = Math.min(delta, nudgeBars);
          nudgeBars -= boosted;
          turns = (turns + direction * (delta + 3 * boosted) / barsPerTurn) % 1;
          const toward = COLOUR_TONE_NUDGE * toneHueLean(tone) - toneTurn;
          const most = COLOUR_TONE_RATE * delta;
          toneTurn += Math.max(-most, Math.min(most, toward));
        }
      }
      lastBars = bars;
      return this.angle;
    },
    resetCues() { direction = 1; nudgeBars = 0; },
    reset() { lastBars = Number.NaN; turns = 0; toneTurn = 0; this.resetCues(); },
  };
}
