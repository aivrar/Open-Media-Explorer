/**
 * Dive targets: boundary points of the dive fractals, one per dive loop.
 *
 * The dive fractals (Psychedelia's Mandelbrot, Mandelbrot Deep, Burning
 * Ship, Tricorn, Multibrot and Orbit Trap) read u_dive_targets[12] and
 * u_dive_count (its shared prelude, psyDiveTableTarget): with a count above
 * 0 each loop of the infinite dive zooms into the next point of the table
 * instead of wandering, so every dive lands somewhere detailed rather than
 * in flat inside or outside.
 *
 * Every point was found with the scene's own iteration (the same formula,
 * sign conventions and bailout as its shader: Burning Ship folds both parts
 * before squaring with no flip of the imaginary axis, so its ship lies at
 * negative imaginary; Tricorn conjugates before squaring; Multibrot raises
 * the polar form to the power): a famous feature or a boundary cell was
 * refined onto the edge of the set, then kept only if, at float32 precision
 * and an iteration budget of 300 (the shader's at a middling depth), a view
 * of each half-width from 0.15 down to 1.5e-7 (beyond the deepest loop, 24
 * halvings) shows at least ten different escape counts and is never mostly
 * inside the set.
 *
 * Multibrot has a table for each whole power 2 to 5 (diveTargetsFor's
 * `power`); a power further than POWER_SNAP from a whole one, or above 5,
 * has none (the shader's own wander). The Auto Morph Power setting also
 * uses that wander because the exponent changes continuously. Tricorn's
 * table is for its power 2.
 * Orbit Trap's points are stored relative to its fractal's centre offset
 * (its shader adds (-0.5, 0) for Mandelbrot, (-1.75, -0.03) for Burning
 * Ship); its Julia mode morphs over time and has none.
 *
 * Each visit gets its own order of the points (the seed), so no two visits
 * dive the same sequence.
 */

import { seededRandom } from './shuffle.js';

/** The most points the shader reads. */
export const DIVE_MAX = 12;
/** How near a whole power a power must be for that power's table. */
export const POWER_SNAP = 0.25;

const MANDELBROT = Object.freeze([
  [-0.7437073682, 0.1319211379], // Seahorse Valley
  [0.2851010258, 0.0111246914], // Elephant Valley
  [-0.0882618942, 0.6542999852], // Triple Spiral Valley
  [-0.7756885534, 0.1364626054], // Seahorse double spiral
  [-0.1011107149, 0.9561230083], // Period-3 bulb dendrite
  [-1.7400712205, 0.0281610186], // Antenna mini-brot
  [-1.4011137063, -0.0002302747], // Feigenbaum point region
  [-0.2354248813, 0.8274002495], // Period-3 bulb spirals
  [0.0015612958, -0.8225069731], // Lower period-3 bulb dendrite
  [0.4288969106, -0.2312611931], // East-side spiral arms
  [0.3249919722, 0.0460549751], // Elephant Valley, upper
  [-0.5251540749, 0.5267543303], // Period-5 bulb neck
]);

// Seahorse Valley spirals and mini-brots, the period-2 neck, the antenna.
const MANDELBROT_DEEP = Object.freeze([
  [-0.7746806115, -0.1374169209],
  [-0.7430303052, 0.1265968980],
  [-0.7448180170, 0.1128422625],
  [-0.7486275566, 0.0583078148],
  [-0.1640716408, -1.0349534855],
  [-0.7223190672, 0.2456714155],
  [-1.6291468977, -0.0206313674],
  [0.3632783044, -0.6431916102],
  [-0.0456408050, 0.9874988331],
  [-0.5371597801, 0.6152573295],
  [-0.1526520938, 1.0401242569],
  [-1.7684283347, 0.0020776928],
]);

// The armada of small ships along the main ship's mast (-1.77..-1.75), the
// filaments toward -1.86 on the antenna, and the hull's flank.
const BURNING_SHIP = Object.freeze([
  [-1.7621857133, -0.0277857140],
  [-1.7516899683, -0.0472759095],
  [-1.7702571429, -0.0497428571],
  [-1.8613380885, -0.0032809560],
  [-1.6234860822, -0.0011991351],
  [-1.5056196823, -0.0029145306],
  [-1.7177968254, -0.0049650794],
  [-1.2499971786, -0.3502543788],
  [-1.7492523812, -0.0398190478],
  [-1.7856165373, -0.0086309463],
  [-1.6493299861, -0.0006109867],
]);

// The horns' cusps and the valleys between them (power 2).
const TRICORN = Object.freeze([
  [0.3821465444, -0.5387823365],
  [-1.3618276014, -0.0178020282],
  [0.6473281963, 0.8973376354],
  [-0.5232522536, -0.0570681462],
  [-0.5232522536, 0.0570681462],
  [0.5791466602, -0.7967188468],
  [0.5785383971, 0.7956900465],
  [0.3821461805, 0.5387820340],
  [0.2723218681, 0.6294542921],
  [0.4856150851, -0.6596671115],
  [-1.0403843586, 0.1128153764],
  [0.4856150794, 0.6596671072],
]);

const MULTIBROT = Object.freeze({
  2: Object.freeze([
    [-0.7437073827, 0.1319211401],
    [0.2851010258, 0.0111246914],
    [-0.0882618942, 0.6542999852],
    [-0.7756885534, 0.1364626054],
    [-0.1011107149, 0.9561230083],
    [-1.7400712205, 0.0281610186],
    [-1.4024968715, -0.0011392753],
    [-0.2351970499, 0.8270322868],
    [0.0015612958, -0.8225069731],
    [0.4288969106, -0.2312611931],
    [-1.2502159631, 0.0351730610],
    [0.3252964655, 0.0463513922],
  ]),
  3: Object.freeze([
    [0.2186686179, 0.9208316276],
    [0.2763558687, -0.9931050894],
    [0.5538808871, 0.3790190492],
    [0.4308559417, -0.0188023929],
    [0.5385283733, -0.6122244460],
    [0.4560172565, 0.5449023160],
    [-0.1769553519, -0.8646363718],
    [-0.1769553676, 0.8646363611],
    [0.5538808871, -0.3790190492],
    [0.5825471924, 0.5988737459],
    [-0.5538584520, -0.3790620925],
    [0.1645568804, -0.7571910863],
  ]),
  4: Object.freeze([
    [0.3257144961, 0.9091923421],
    [0.6901723567, 0.7934772397],
    [0.7175943892, -0.4399158873],
    [-0.7481957938, -0.2042772779],
    [-0.5041683131, -0.4430594130],
    [-0.7063965003, -0.3008485655],
    [-0.1314185943, 0.6587352359],
    [0.4317844078, -0.9707456943],
    [0.5828703700, 0.5365740768],
    [-0.9115740433, 0.2226852990],
    [0.6193417790, -1.0565481663],
    [-0.7481995571, 0.2042695369],
  ]),
  5: Object.freeze([
    [-0.6470336327, -0.4676097469],
    [0.4676097412, 0.6470336045],
    [0.6458678151, -0.0855910863],
    [0.8376968704, 0.7431410777],
    [0.3268550194, -0.7532956493],
    [-0.8151404154, 0.7461762218],
    [0.8150947223, -0.7462454989],
    [0.5271088580, -0.7403806172],
    [-0.7424674848, 0.8384811051],
    [-0.5882430262, 0.8804050448],
    [0.6470336071, 0.4676097380],
    [-0.2352421294, 0.7872955088],
  ]),
});

const shift = (rows, dx, dy) => Object.freeze(rows.map(([x, y]) => [x - dx, y - dy]));
const ORBIT_TRAP = Object.freeze({
  0: shift(MANDELBROT, -0.5, 0), // Mandelbrot
  2: shift(BURNING_SHIP, -1.75, -0.03), // Burning Ship
});

/** The scenes that read a dive table. */
export const DIVE_SCENES = Object.freeze(['mandelbrot', 'mandelbrot_deep', 'burning_ship', 'tricorn', 'multibrot', 'orbit_trap']);

/** The whole power `power` snaps to (`fallback` when none is given), or
 *  null (none near enough). */
function wholePower(power, fallback) {
  const given = power !== null && power !== undefined && Number.isFinite(Number(power)) ? Number(power) : fallback;
  const whole = Math.round(given);
  return Math.abs(given - whole) <= POWER_SNAP ? whole : null;
}

/** The table of `sceneId` (rows of [x, y]) for a power and mode, or null. */
export function diveTable(sceneId, { power = null, mode = null, morph = 0 } = {}) {
  switch (sceneId) {
    case 'mandelbrot': return MANDELBROT;
    case 'mandelbrot_deep': return MANDELBROT_DEEP;
    case 'burning_ship': return BURNING_SHIP;
    case 'tricorn': return wholePower(power, 2) === 2 ? TRICORN : null;
    case 'multibrot': return morph > 0 ? null : MULTIBROT[wholePower(power, 3)] || null;
    case 'orbit_trap': return ORBIT_TRAP[Math.trunc(Number(mode) || 0)] || null;
    default: return null;
  }
}

/** What the table of `sceneId` depends on, from its values: a key that
 *  changes only when the table does; null for a scene with no dive. */
export function diveTableKey(sceneId, values = {}) {
  switch (sceneId) {
    case 'mandelbrot': case 'mandelbrot_deep': case 'burning_ship': return sceneId;
    case 'tricorn': return `tricorn:${wholePower(values?.power, 2)}`;
    case 'multibrot': return values?.morph > 0 ? 'multibrot:morph' : `multibrot:${wholePower(values?.power, 3)}`;
    case 'orbit_trap': return `orbit_trap:${Math.trunc(Number(values?.fractal_type) || 0)}`;
    default: return null;
  }
}

/** A number from a string (FNV-1a). */
function textSeed(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * The dive table for `sceneId`, ready for the shader: { flat:
 * Float32Array(24) (x, y pairs; unused slots 0), count }, the points in an
 * order of their own for `seed` (the same seed, the same order); null when
 * the scene (or its power or mode) has none.
 */
export function diveTargetsFor(sceneId, { seed = 0, power = null, mode = null, morph = 0 } = {}) {
  const rows = diveTable(sceneId, { power, mode, morph });
  if (!rows || !rows.length) return null;
  const order = rows.slice(0, DIVE_MAX);
  const mixed = (textSeed(String(sceneId)) ^ Math.imul((Number(seed) >>> 0) + 1, 0x9e3779b1)) >>> 0;
  const random = seededRandom(mixed || 1);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const kept = order[index];
    order[index] = order[other];
    order[other] = kept;
  }
  const flat = new Float32Array(DIVE_MAX * 2);
  order.forEach(([x, y], index) => {
    flat[index * 2] = x;
    flat[index * 2 + 1] = y;
  });
  return { flat, count: order.length };
}
