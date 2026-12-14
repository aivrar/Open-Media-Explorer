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
  cyber_glitch: 'Cyberpunk Glitch',
  signal_tear: 'Signal Tear',
  crt_overdrive: 'CRT Overdrive',
});

// Continuous motion only. Audio and the optional spill are independent.
export const NOW_PLAYING_ART_FX_MOTION = Object.freeze({
  off: 'static',
  crt: 'static',
  glitch: 'animated',
  grain: 'animated',
  vhs: 'animated',
  chromatic: 'static',
  halftone: 'static',
  dither: 'static',
  pixelate: 'static',
  ascii: 'static',
  led_wall: 'static',
  liquid_glass: 'animated',
  wave: 'animated',
  prism_split: 'static',
  neon_contour: 'animated',
  oil_paint: 'static',
  watercolour: 'static',
  holo_foil: 'animated',
  stained_glass: 'static',
  velvet_duotone: 'animated',
  cyber_glitch: 'animated',
  signal_tear: 'animated',
  crt_overdrive: 'animated',
});

export function isAnimatedArtFx(id) {
  return NOW_PLAYING_ART_FX_MOTION[id] === 'animated';
}

export function artFxMeta(id) {
  if (typeof id !== 'string' || !Object.hasOwn(ART_EFFECTS, id)) id = 'off';
  return {
    id, label: ART_EFFECTS[id], motion: NOW_PLAYING_ART_FX_MOTION[id],
    extreme: ['cyber_glitch', 'signal_tear', 'crt_overdrive'].includes(id),
  };
}

export const NOW_PLAYING_ART_DEFAULTS = Object.freeze({
  nowPlayingArtFx: 'off',
  nowPlayingArtFxStrength: 60,
  nowPlayingArtFxReactive: true,
  nowPlayingArtFxBleed: false,
});
export const ART_DEFAULTS = NOW_PLAYING_ART_DEFAULTS;

export function normalizeArtSettings(settings) {
  const id = settings?.nowPlayingArtFx;
  const raw = settings?.nowPlayingArtFxStrength;
  const level = typeof raw === 'string' && /^-?\d+$/.test(raw.trim()) ? Number(raw) : raw;
  return {
    nowPlayingArtFx: typeof id === 'string' && Object.hasOwn(ART_EFFECTS, id) ? id : ART_DEFAULTS.nowPlayingArtFx,
    nowPlayingArtFxStrength: Number.isFinite(level)
      ? Math.max(0, Math.min(100, Math.round(level))) : ART_DEFAULTS.nowPlayingArtFxStrength,
    nowPlayingArtFxReactive: settings?.nowPlayingArtFxReactive !== false,
    nowPlayingArtFxBleed: settings?.nowPlayingArtFxBleed === true,
  };
}
