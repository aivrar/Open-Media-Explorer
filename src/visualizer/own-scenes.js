/** Original scene modules, loaded individually. Sound Response scales the
 *  limited bands. Scenes using the shared enamel material shift pigment hue.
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
  chromatic_wormhole: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  lotus_portal: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  mobius_infinity: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  ferrofluid_bloom: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  batik_silk: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  kaleidosphere: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  mirror_corridor: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  moire_mandala: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  aurora_vortex: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  sound_caustics: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  constellation_loom: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  chromatic_lava: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  cosmic_jellyfish: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  coral_waves: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  quantum_orbitals: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  stained_vortex: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  filigree_cathedral: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  // Up to 72 distance steps, including the reflected path, plus surface normals.
  mercury_canyon: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  spiral_sanctum: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  obsidian_cloister: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  luminous_aqueduct: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  celestial_vault: Object.freeze({ cost: 'heavy', maxSpeed: 1.5, drift: true }),
  inversion_maelstrom: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  filigree_vortex: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  silk_eddies: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  arabesque_infinity: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
  mobius_scrollwork: Object.freeze({ cost: 'light', maxSpeed: 1.5, drift: true }),
  chrono_tapestry: Object.freeze({ cost: 'medium', maxSpeed: 1.5, drift: true }),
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
  fxCalm: OWN_SCENES_SETTINGS[id].fxCalm ?? false,
  fxNone: false,
  fxLeftOut: NO_FX_LEFT_OUT,
  // Drift where allowed: the scene's own plan (drift.js), chosen automatically.
  drift: OWN_SCENES_SETTINGS[id].drift ? undefined : false,
  links: null,
  defaults: null,
});

/** Every one of World Media's own scenes, in the shape of scenes.js entries.
 *  Hue: the color family of its four palette looks taken together - cool
 *  where three of four are blue, green, violet or silver (Filigree Cathedral,
 *  Mercury Canyon, Inversion Maelstrom, Filigree Vortex), warm where they
 *  are mostly gold and red, rainbow where they span both evenly. */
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
  own('chromatic_wormhole', 'Chromatic Wormhole', 'Optical', 'chromatic-wormhole', 'lively', 'rainbow', () => import('./own/chromatic-wormhole.js'), 'geometric'),
  own('lotus_portal', 'Sacred Lotus Portal', 'Optical', 'lotus-portal', 'calm', 'rainbow', () => import('./own/lotus-portal.js'), 'organic'),
  own('mobius_infinity', 'Mobius Infinity', 'Optical', 'mobius-infinity', 'calm', 'rainbow', () => import('./own/mobius-infinity.js'), 'geometric'),
  own('ferrofluid_bloom', 'Opalescent Ferrofluid', 'Optical', 'ferrofluid-bloom', 'lively', 'rainbow', () => import('./own/ferrofluid-bloom.js'), 'organic'),
  own('batik_silk', 'Psychedelic Batik', 'Patterns', 'batik-silk', 'calm', 'rainbow', () => import('./own/batik-silk.js'), 'organic'),
  own('kaleidosphere', 'Kaleidosphere', 'Optical', 'kaleidosphere', 'lively', 'rainbow', () => import('./own/kaleidosphere.js'), 'geometric'),
  own('mirror_corridor', 'Mirror Corridor', 'Optical', 'mirror-corridor', 'lively', 'rainbow', () => import('./own/mirror-corridor.js'), 'geometric'),
  own('moire_mandala', 'Moire Mandala', 'Patterns', 'moire-mandala', 'lively', 'rainbow', () => import('./own/moire-mandala.js'), 'geometric'),
  own('aurora_vortex', 'Aurora Vortex', 'Cosmic', 'aurora-vortex', 'calm', 'rainbow', () => import('./own/aurora-vortex.js'), 'organic'),
  own('sound_caustics', 'Sound Caustics', 'Cosmic', 'sound-caustics', 'lively', 'rainbow', () => import('./own/sound-caustics.js'), 'organic'),
  own('constellation_loom', 'Constellation Loom', 'Cosmic', 'constellation-loom', 'calm', 'rainbow', () => import('./own/constellation-loom.js'), 'geometric'),
  own('chromatic_lava', 'Chromatic Lava', 'Cosmic', 'chromatic-lava', 'calm', 'rainbow', () => import('./own/chromatic-lava.js'), 'organic'),
  own('cosmic_jellyfish', 'Cosmic Jellyfish', 'Cosmic', 'cosmic-jellyfish', 'calm', 'rainbow', () => import('./own/cosmic-jellyfish.js'), 'organic'),
  own('coral_waves', 'Coral Waves', 'Cosmic', 'coral-waves', 'calm', 'rainbow', () => import('./own/coral-waves.js'), 'organic'),
  own('quantum_orbitals', 'Quantum Orbitals', 'Math', 'quantum-orbitals', 'calm', 'rainbow', () => import('./own/quantum-orbitals.js'), 'geometric'),
  own('stained_vortex', 'Stained Vortex', 'Patterns', 'stained-vortex', 'lively', 'rainbow', () => import('./own/stained-vortex.js'), 'geometric'),
  own('filigree_cathedral', 'Filigree Cathedral', 'Fractals', 'filigree-cathedral', 'calm', 'cool', () => import('./own/filigree-cathedral.js'), 'geometric'),
  own('mercury_canyon', 'Mercury Canyon', 'Optical', 'mercury-canyon', 'lively', 'cool', () => import('./own/mercury-canyon.js'), 'geometric'),
  own('spiral_sanctum', 'Spiral Sanctum', 'Fractals', 'spiral-sanctum', 'calm', 'rainbow', () => import('./own/spiral-sanctum.js'), 'geometric'),
  own('obsidian_cloister', 'Obsidian Cloister', 'Fractals', 'obsidian-cloister', 'calm', 'rainbow', () => import('./own/obsidian-cloister.js'), 'geometric'),
  own('luminous_aqueduct', 'Luminous Aqueduct', 'Optical', 'luminous-aqueduct', 'calm', 'rainbow', () => import('./own/luminous-aqueduct.js'), 'geometric'),
  own('celestial_vault', 'Celestial Vault', 'Cosmic', 'celestial-vault', 'calm', 'rainbow', () => import('./own/celestial-vault.js'), 'geometric'),
  own('inversion_maelstrom', 'Inversion Maelstrom', 'Fractals', 'inversion-maelstrom', 'lively', 'cool', () => import('./own/inversion-maelstrom.js'), 'organic'),
  own('filigree_vortex', 'Filigree Vortex', 'Optical', 'filigree-vortex', 'lively', 'cool', () => import('./own/filigree-vortex.js'), 'organic'),
  own('silk_eddies', 'Silk Eddies', 'Patterns', 'silk-eddies', 'calm', 'rainbow', () => import('./own/silk-eddies.js'), 'organic'),
  own('arabesque_infinity', 'Arabesque Infinity', 'Patterns', 'arabesque-infinity', 'calm', 'rainbow', () => import('./own/arabesque-infinity.js'), 'geometric'),
  own('mobius_scrollwork', 'Mobius Scrollwork', 'Math', 'mobius-scrollwork', 'lively', 'rainbow', () => import('./own/mobius-scrollwork.js'), 'geometric'),
  own('chrono_tapestry', 'Chrono Tapestry', 'Optical', 'chrono-tapestry', 'calm', 'rainbow', () => import('./own/chrono-tapestry.js'), 'geometric'),
]);

/** World Media's own scenes offered: all of them once released, else none. */
export const OFFERED_OWN_SCENES = Object.freeze(OWN_SCENES_RELEASED ? [...OWN_SCENE_ENTRIES] : []);
