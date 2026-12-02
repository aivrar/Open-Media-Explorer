/** Original scene modules, loaded individually. Sound Response scales the
 *  limited bands. The fractal materials use them for geometry and chroma.
 *  Each palette is offered as a look. */

/** Whether World Media's own scenes are offered (scenes.js SCENES). */
export const OWN_SCENES_RELEASED = true;

/** Render settings for each original scene. */
export const OWN_SCENES_PROPOSED = Object.freeze({
  // 28 ridges (48 at most), two value-noise reads each.
  band_ridges: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  // 5 rings (8 at most), a few sines each.
  band_ring: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  // One hexagon lookup and three distances.
  hex_weave: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  // Six simplex-noise reads (the field and its slope).
  contour_lines: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  // 4 layers (5 at most), a few sines each.
  petal_bloom: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  nebula_orbit: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  apollonian_glass: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  escher_mirrors: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  magnetic_basins: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  biomorph_reef: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  hyper_carpet: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  julia_morph: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  prism_temple: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
});

/** The settings used by the renderer and the scene picker. */
export const OWN_SCENES_SETTINGS = OWN_SCENES_PROPOSED;

const NO_FX_LEFT_OUT = Object.freeze([]);
const own = (id, name, category, base, mood, hue, load, character) => Object.freeze({
  id,
  name,
  category,
  file: `own/${base}.js`,
  cost: OWN_SCENES_SETTINGS[id].cost,
  // The shader reads the limited bands directly.
  audio: 'shader',
  load,
  mood,
  hue,
  ...(character ? { character } : {}),
  maxSpeed: OWN_SCENES_SETTINGS[id].maxSpeed,
  fxCalm: false,
  fxNone: false,
  fxLeftOut: NO_FX_LEFT_OUT,
  // Drift where allowed: the scene's own plan (drift.js), chosen automatically.
  drift: OWN_SCENES_SETTINGS[id].drift ? undefined : false,
  links: null,
  defaults: null,
});

/** Every one of World Media's own scenes, in the shape of scenes.js entries. */
export const OWN_SCENE_ENTRIES = Object.freeze([
  own('band_ridges', 'Band Ridgelines', 'Sound Shapes', 'band-ridges', 'calm', 'warm', () => import('./own/band-ridges.js')),
  own('band_ring', 'Sound Ring', 'Sound Shapes', 'band-ring', 'lively', 'rainbow', () => import('./own/band-ring.js')),
  own('hex_weave', 'Hex Weave', 'Patterns', 'hex-weave', 'calm', 'warm', () => import('./own/hex-weave.js')),
  own('contour_lines', 'Contour Lines', 'Patterns', 'contour-lines', 'calm', 'cool', () => import('./own/contour-lines.js')),
  own('petal_bloom', 'Petal Bloom', 'Sound Shapes', 'petal-bloom', 'calm', 'warm', () => import('./own/petal-bloom.js')),
  own('nebula_orbit', 'Nebula Orbit', 'Fractals', 'nebula-orbit', 'calm', 'rainbow', () => import('./own/nebula-orbit.js'), 'organic'),
  own('apollonian_glass', 'Apollonian Glass', 'Fractals', 'apollonian-glass', 'lively', 'rainbow', () => import('./own/apollonian-glass.js'), 'geometric'),
  own('escher_mirrors', 'Escher Mirrors', 'Fractals', 'escher-mirrors', 'calm', 'rainbow', () => import('./own/escher-mirrors.js'), 'geometric'),
  own('magnetic_basins', 'Magnetic Basins', 'Fractals', 'magnetic-basins', 'calm', 'rainbow', () => import('./own/magnetic-basins.js'), 'organic'),
  own('biomorph_reef', 'Biomorph Reef', 'Fractals', 'biomorph-reef', 'lively', 'rainbow', () => import('./own/biomorph-reef.js'), 'organic'),
  own('hyper_carpet', 'Hyper Carpet', 'Fractals', 'hyper-carpet', 'lively', 'rainbow', () => import('./own/hyper-carpet.js'), 'geometric'),
  own('julia_morph', 'Julia Morph', 'Fractals', 'julia-morph', 'lively', 'rainbow', () => import('./own/julia-morph.js'), 'organic'),
  own('prism_temple', 'Prism Temple', 'Fractals', 'prism-temple', 'calm', 'rainbow', () => import('./own/prism-temple.js'), 'geometric'),
]);

/** World Media's own scenes offered: all of them once released, else none. */
export const OFFERED_OWN_SCENES = Object.freeze(OWN_SCENES_RELEASED ? [...OWN_SCENE_ENTRIES] : []);
