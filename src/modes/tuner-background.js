/** Host the shared picture behind the Tuner while the backdrop is enabled. */
import { TUNER_BACKGROUND_RELEASED, tunerBackgroundOpacity, tunerBackgroundAllowsPlayback,
  tunerBackgroundShownLevel, tunerBackgroundWanted,
} from '../lib/tuner-background.js';
import { nowPlayingVisualizerWanted, prefersReducedMotion } from '../lib/now-playing-background.js';
import { attachVisualizerBackdrop } from './visualizer-backdrop.js';

export function attachTunerBackground(root, {
  released = TUNER_BACKGROUND_RELEASED,
  ...options
} = {}) {
  if (!released || !root) return () => {};
  return attachVisualizerBackdrop(root, {
    ...options,
    owner: 'tuner',
    mode: 'tuner',
    layerClass: 'tuner-viz-bg',
    activeClass: 'has-viz-bg',
    wanted: (appState, context) => tunerBackgroundWanted(appState, context),
    // Only the sound stopped (the setting, the notice and the item still
    // qualify): the short wait before it goes.
    armed: (appState) => {
      const settings = appState.settings || {};
      return settings.tunerVisualizerBackground === true && settings.visualizerNoticeSeen === true
        && tunerBackgroundAllowsPlayback(appState.currentItem);
    },
    // How strongly it shows (the Tuner's stepper).
    level: (appState) => tunerBackgroundOpacity(tunerBackgroundShownLevel(appState.settings || {})),
    handoff: (appState, context) => appState.mode === 'visualizer'
      || (appState.mode === 'now-playing'
        && nowPlayingVisualizerWanted(appState, { ...context, reducedMotion: prefersReducedMotion() })),
  });
}
