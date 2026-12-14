// Keep the shader library out of the settings and initial tab bundles.
export const ART_EFFECTS = Object.freeze({
  off: 'Off',
  crt: 'CRT Scanlines',
  glitch: 'Glitch',
  grain: 'Film Grain',
  vhs: 'VHS Tape',
  chromatic: 'Chromatic Aberration',
  halftone: 'Halftone',
  dither: 'Dither',
  pixelate: 'Pixelate',
  ascii: 'ASCII',
  led_wall: 'LED Wall',
  liquid_glass: 'Liquid Glass',
  wave: 'Wave',
  prism_split: 'Prism Split',
  neon_contour: 'Neon Contour',
  oil_paint: 'Oil Paint',
  watercolour: 'Watercolor',
  holo_foil: 'Holo Foil',
  stained_glass: 'Stained Glass',
  velvet_duotone: 'Velvet Duotone',
});

export const ART_DEFAULTS = Object.freeze({
  nowPlayingArtFx: 'off',
  nowPlayingArtFxStrength: 60,
  nowPlayingArtFxReactive: true,
});

export function normalizeArtSettings(settings) {
  const id = settings?.nowPlayingArtFx;
  const raw = settings?.nowPlayingArtFxStrength;
  const level = typeof raw === 'string' && /^-?\d+$/.test(raw.trim()) ? Number(raw) : raw;
  return {
    nowPlayingArtFx: typeof id === 'string' && Object.hasOwn(ART_EFFECTS, id) ? id : ART_DEFAULTS.nowPlayingArtFx,
    nowPlayingArtFxStrength: Number.isFinite(level)
      ? Math.max(0, Math.min(100, Math.round(level))) : ART_DEFAULTS.nowPlayingArtFxStrength,
    nowPlayingArtFxReactive: settings?.nowPlayingArtFxReactive !== false,
  };
}
