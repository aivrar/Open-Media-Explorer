/**
 * What is drawn behind the Now Playing tab, as plain settings: the cover
 * (a blurred copy of the picture), the Visualizer, both or neither, how
 * strongly each shows, and which optional sections the tab lists.
 *
 * Pure: no DOM, no state. modes/now-playing.js and its options popover
 * (modes/now-playing-options.js) read these; lib/state.js keeps the values.
 */

import { normalizeArtSettings } from './now-playing-art.js';
import { tunerBackgroundAllowsPlayback } from './tuner-background.js';

export const NOW_PLAYING_BACKGROUND_MODES = Object.freeze(['off', 'cover', 'visualizer', 'cover-visualizer']);
export const NOW_PLAYING_BACKGROUND_LABELS = Object.freeze({
  off: 'Off',
  cover: 'Cover',
  visualizer: 'Visualizer',
  'cover-visualizer': 'Cover + Visualizer',
});

export const DEFAULT_NOW_PLAYING_BACKGROUND = 'cover';
export const DEFAULT_NOW_PLAYING_COVER_LEVEL = 60;
export const DEFAULT_NOW_PLAYING_VISUALIZER_LEVEL = 35;
export const DEFAULT_NOW_PLAYING_DETAILS = true;
export const NOW_PLAYING_SONG_ART_PLACEMENTS = Object.freeze(['main', 'side']);
export const NOW_PLAYING_SONG_ART_PLACEMENT_LABELS = Object.freeze({
  main: 'Main cover',
  side: 'Beside info',
});
export const DEFAULT_NOW_PLAYING_SONG_ART_PLACEMENT = 'main';
export const NOW_PLAYING_LEVEL_MIN = 1;
export const NOW_PLAYING_LEVEL_MAX = 100;

/** Everything the options popover's Reset puts back. */
export const NOW_PLAYING_DISPLAY_DEFAULTS = Object.freeze({
  nowPlayingBackground: DEFAULT_NOW_PLAYING_BACKGROUND,
  nowPlayingBackgroundLast: DEFAULT_NOW_PLAYING_BACKGROUND,
  nowPlayingCoverLevel: DEFAULT_NOW_PLAYING_COVER_LEVEL,
  nowPlayingVisualizerLevel: DEFAULT_NOW_PLAYING_VISUALIZER_LEVEL,
  nowPlayingBackgroundBlur: 'medium',
  nowPlayingDetails: DEFAULT_NOW_PLAYING_DETAILS,
  nowPlayingWikipedia: true,
  nowPlayingSongArt: true,
  nowPlayingSongArtPlacement: DEFAULT_NOW_PLAYING_SONG_ART_PLACEMENT,
});

export function normalizeNowPlayingSongArtPlacement(value) {
  return value === 'side' ? 'side' : DEFAULT_NOW_PLAYING_SONG_ART_PLACEMENT;
}

export function normalizeNowPlayingBackground(value) {
  return typeof value === 'string' && NOW_PLAYING_BACKGROUND_MODES.includes(value)
    ? value
    : DEFAULT_NOW_PLAYING_BACKGROUND;
}

export function lastBackgroundMode(settings) {
  const mode = normalizeNowPlayingBackground(settings.nowPlayingBackground);
  if (mode !== 'off') return mode;
  const previous = normalizeNowPlayingBackground(settings.nowPlayingBackgroundLast);
  return previous === 'off' ? DEFAULT_NOW_PLAYING_BACKGROUND : previous;
}

/** A level: a whole number from 1 to 100; anything else is `fallback`.
 *  Only a number or a string of plain digits counts (as the Tuner's level). */
export function normalizeNowPlayingLevel(value, fallback) {
  const plain = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()));
  if (!plain) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < NOW_PLAYING_LEVEL_MIN) return fallback;
  return Math.min(NOW_PLAYING_LEVEL_MAX, n);
}

export function normalizeNowPlayingCoverLevel(value) {
  return normalizeNowPlayingLevel(value, DEFAULT_NOW_PLAYING_COVER_LEVEL);
}

export function normalizeNowPlayingVisualizerLevel(value) {
  return normalizeNowPlayingLevel(value, DEFAULT_NOW_PLAYING_VISUALIZER_LEVEL);
}

/** Clamp a background level to 1..100. */
export function clampNowPlayingLevel(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return NOW_PLAYING_LEVEL_MIN;
  return Math.max(NOW_PLAYING_LEVEL_MIN, Math.min(NOW_PLAYING_LEVEL_MAX, n));
}

/** A level as an opacity: the level in percent. */
export function nowPlayingLevelOpacity(level) {
  return clampNowPlayingLevel(level) / 100;
}

export function backgroundHasCover(mode) {
  const m = normalizeNowPlayingBackground(mode);
  return m === 'cover' || m === 'cover-visualizer';
}

export function backgroundHasVisualizer(mode) {
  const m = normalizeNowPlayingBackground(mode);
  return m === 'visualizer' || m === 'cover-visualizer';
}

/** The display settings as the tab uses them, from any saved settings. */
export function nowPlayingDisplay(settings = {}) {
  const s = settings || {};
  const background = normalizeNowPlayingBackground(s.nowPlayingBackground);
  return {
    background,
    cover: backgroundHasCover(background),
    visualizer: backgroundHasVisualizer(background),
    coverLevel: normalizeNowPlayingCoverLevel(s.nowPlayingCoverLevel),
    visualizerLevel: normalizeNowPlayingVisualizerLevel(s.nowPlayingVisualizerLevel),
    details: s.nowPlayingDetails !== false,
    wikipedia: s.nowPlayingWikipedia !== false,
    songArt: s.nowPlayingSongArt !== false,
    songArtPlacement: normalizeNowPlayingSongArtPlacement(s.nowPlayingSongArtPlacement),
    artFxBleed: normalizeArtSettings(s).nowPlayingArtFxBleed,
  };
}

/** Whether the Visualizer would be drawn behind Now Playing: the setting
 *  asks for it, the flashing-lights notice was accepted, sound plays, the
 *  item is not known speech, and the system does not ask for less motion.
 *  (Whether the tab is showing is the caller's part.) */
export function nowPlayingVisualizerWanted(appState, { browserPlaying = false, reducedMotion = false } = {}) {
  const settings = appState?.settings || {};
  if (reducedMotion === true) return false;
  if (!backgroundHasVisualizer(settings.nowPlayingBackground)) return false;
  if (settings.visualizerNoticeSeen !== true) return false;
  const activeSound = appState?.isPlaying === true || browserPlaying === true;
  if (!activeSound) return false;
  return browserPlaying === true && !appState?.currentItem
    ? true
    : tunerBackgroundAllowsPlayback(appState?.currentItem);
}

/** Whether the system asks for reduced motion (false when it cannot say). */
export function prefersReducedMotion(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch (_) {
    return false;
  }
}
