/**
 * Dive wrap: adapts the vendored dive fractals' shaders when they register,
 * leaving the vendored files untouched (as flight-shading.js does for the
 * flights). Only in Infinite Dive mode (u_zoom_mode < 0.5), and only for the
 * scenes whose dives are steered by the dive table (u_dive_count, in the
 * shared prelude: psyZoomTargetAt), each dive cycle:
 *
 *   - starts DIVE_START dive units in, so the loop skips the zoom out to the
 *     whole set (or the whole ship) it otherwise shows every cycle;
 *   - turns the complex plane about the dive target by the golden angle per
 *     cycle, so each cycle comes in from a fresh direction;
 *   - moves the palette on by DIVE_PALETTE_STEP per cycle, so one cycle does
 *     not look like the last.
 *
 * The next view during the hand-off belongs to the next cycle (its dive is
 * below DIVE_START), so at the cycle boundary the outgoing and incoming
 * views match exactly: no jump. Classic One-Way mode is left as it was.
 * Every replacement must match, or the shader is left as it was (the test
 * checks each one matches, so a vendor re-import cannot silently drop it).
 */

/** Dive units skipped at the start of each cycle. */
export const DIVE_START = 3;
/** Radians the view turns per dive cycle. */
export const DIVE_GOLDEN_ANGLE = 2.39996323;
/** Palette phase moved on per dive cycle. */
export const DIVE_PALETTE_STEP = 0.381966;

/** Scene name -> the palette function's first line (its `t` is shifted). */
export const DIVE_WRAP_SCENES = Object.freeze({
  burning_ship: 'vec3 shipPalette(float t) {',
  mandelbrot: 'vec3 getColor(float t, float time) {',
  mandelbrot_deep: 'vec3 getPal(float t) {',
  tricorn: 'vec3 tricornPalette(float t) {',
  multibrot: 'vec3 multiPalette(float t) {',
});

const DIVE_WRAP_GLSL = `
float psyDivePalShift = 0.0;
float psyDiveStart() { return u_zoom_mode < 0.5 && u_dive_count > 0.5 ? ${DIVE_START.toFixed(1)} : 0.0; }
float psyDiveCycleOf(float dive) {
    if (psyDiveStart() <= 0.0) return 0.0;
    float d = psyZoomDepth(u_zoom_depth);
    float cycle = floor(psyZoomTravel(u_unwrapped_time, u_zoom_speed) / d);
    return dive < psyDiveStart() ? cycle + 1.0 : cycle;
}
vec2 psyDiveTurn(vec2 uv, float cycle) {
    if (psyDiveStart() <= 0.0) return uv;
    return rot2(-mod(cycle, 64.0) * ${DIVE_GOLDEN_ANGLE}) * uv;
}
float psyDivePalette(float cycle) {
    return fract(cycle * ${DIVE_PALETTE_STEP});
}
`;

/** [name, pattern, replacement(match)] applied in order; each must match once. */
function replacementsFor(paletteHead) {
  return [
    ['prelude', 'uniform float u_zoom_depth;', (m) => `${m}\n${DIVE_WRAP_GLSL}`],
    ['palette', paletteHead, (m) => `${m}\n    t += psyDivePalShift;`],
    ['view', /float zoom = pow\(2\.0, -dive\);\s*vec2 c = target \+ uv \* zoom \* 3\.0;/, () => [
      'float zoom = pow(2.0, -dive);',
      '    float psyDiveCycle = psyDiveCycleOf(dive);',
      '    psyDivePalShift = psyDivePalette(psyDiveCycle);',
      '    vec2 c = target + psyDiveTurn(uv, psyDiveCycle) * zoom * 3.0;',
    ].join('\n')],
    ['dive', 'float dive = psyZoomDive(effectTime, u_zoom_speed, u_zoom_mode, u_zoom_depth);',
      (m) => m.replace(');', ') + psyDiveStart();')],
    ['nextDive', 'float nextDive = psyZoomNextDive(effectTime, u_zoom_speed, u_zoom_depth);',
      (m) => m.replace(');', ') + psyDiveStart();')],
  ];
}

/** The wrapped shader text and which replacements matched:
 *  { shader, matched: { prelude, palette, view, dive, nextDive }, ok }.
 *  `ok` false: `shader` is the input unchanged. */
export function diveShaderFor(name, shader) {
  const head = DIVE_WRAP_SCENES[name];
  const matched = {};
  if (!head || typeof shader !== 'string' || !shader.includes('psyZoomTarget')) return { shader, matched, ok: false };
  let out = shader;
  let ok = true;
  for (const [key, pattern, make] of replacementsFor(head)) {
    const literal = typeof pattern === 'string';
    const found = literal ? out.indexOf(pattern) : out.search(pattern);
    const text = found < 0 ? '' : (literal ? pattern : out.match(pattern)[0]);
    const once = found >= 0 && (literal ? out.indexOf(pattern, found + 1) < 0 : out.slice(found + 1).search(pattern) < 0);
    matched[key] = once;
    if (!once) { ok = false; continue; }
    out = out.slice(0, found) + make(text) + out.slice(found + text.length);
  }
  return ok ? { shader: out, matched, ok } : { shader, matched, ok };
}

/** `def` with its shader wrapped when it is a dive fractal (else `def`). */
export function withDiveShader(def) {
  if (!def || !Object.hasOwn(DIVE_WRAP_SCENES, def.name) || !def.diveTargets) return def;
  const wrapped = diveShaderFor(def.name, def.shader);
  return wrapped.ok ? { ...def, shader: wrapped.shader } : def;
}

/** An EffectRegistry whose register() wraps the dive fractals first. */
export function diveRegistry(registry) {
  return { ...registry, register: (def) => registry.register(withDiveShader(def)) };
}
