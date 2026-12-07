/** The Visualizer tab, the Tuner and Now Playing share a lazy-loaded Visualizer mount. */
import { getState, saveSettings, subscribe } from '../lib/state.js';
import {
  artworkSourceFor, isArtworkRelayUrl, isStationImageSource, playlistCoverSourceFor, resolveArtworkRelay,
} from '../lib/artwork.js';
import { stationImageUrl } from '../lib/station-images.js';
import { getAudioSignal } from '../lib/player.js';
import { getBrowserState, isBrowserPlayingAudio, makeLiveBrowserItem } from '../lib/browser-client.js';
import { TUNER_BACKGROUND_RELEASED, tunerBackgroundWanted } from '../lib/tuner-background.js';
import { nowPlayingVisualizerWanted, prefersReducedMotion } from '../lib/now-playing-background.js';
import { hostVisualizer, visualizerHolder } from '../lib/visualizer-slot.js';

const defaultLoad = () => import('../visualizer/visualizer.js');
let loadVisualizer = defaultLoad;

/** Same-origin pictures the 3D overlay can read as they are. */
const SAME_ORIGIN_ART = /^\/api\/v1\/(assets|computer\/art)\//;

/** What plays the sound now: the Browser tab (when the player is idle) or
 *  the player's item. */
function artworkItem(state) {
  const item = state().currentItem;
  if (!item && isBrowserPlayingAudio()) return makeLiveBrowserItem(getBrowserState());
  return item || null;
}

/** The cover of what plays now, as found (any address). */
export function currentArtworkUrl(state = getState) {
  const item = artworkItem(state);
  return artworkSourceFor(item) || item?.thumbnail || item?._extra?.artworkUrl || '';
}

/** The cover of what plays now as an address the 3D overlay can read: a
 *  same-origin asset or Computer picture as it is, the user's station
 *  picture through its authenticated blob, any other cover through the
 *  app's artwork relay. '' when there is none. */
export async function resolveCurrentArtworkUrl(state = getState, url = currentArtworkUrl(state)) {
  const wanted = String(url || '').trim();
  if (!wanted) return '';
  if (SAME_ORIGIN_ART.test(wanted) || isArtworkRelayUrl(wanted)) return wanted;
  if (isStationImageSource(wanted)) return stationImageUrl(wanted);
  if (!/^https?:\/\//i.test(wanted)) return '';
  const item = artworkItem(state);
  if (!item) return '';
  // A copy: the relay answer never changes the item the player holds.
  const copy = await resolveArtworkRelay({ ...item, thumbnail: wanted });
  if (isArtworkRelayUrl(copy?.thumbnail)) return copy.thumbnail.trim();
  const cover = playlistCoverSourceFor(item);
  return cover ? stationImageUrl(cover) : '';
}

export function setVisualizerLoaderForTests(loader) {
  loadVisualizer = loader || defaultLoad;
}

export function showVisualizer(host, owner, {
  doc = globalThis.document,
  load = loadVisualizer,
  state = getState,
  on = subscribe,
  save = saveSettings,
  signal = getAudioSignal,
  mountOptions = {},
  onError,
} = {}) {
  return hostVisualizer(host, {
    owner, doc, load, onError,
    options: () => ({
      signal: signal(),
      getSettings: () => state().settings,
      saveSettings: save,
      subscribeSettings: (fn) => on('settings-change', fn),
      keepIdling: ({ background }) => background && (state().isPlaying === true || isBrowserPlayingAudio()),
      getArtworkUrl: () => currentArtworkUrl(state),
      resolveArtworkUrl: (url) => resolveCurrentArtworkUrl(state, url),
      subscribeArtwork: (fn) => on('current-item', fn),
      ...mountOptions,
    }),
  });
}

let leaveTab = null;

export function renderVisualizer(host, options) {
  leaveTab?.();
  const release = showVisualizer(host, 'tab', {
    ...options,
    onError(root) {
      root.innerHTML = '<div class="boot-state"><p>The visualizer could not be loaded.</p></div>';
    },
  });
  const state = options?.state || getState;
  const on = options?.on || subscribe;
  const unsubscribe = on('mode-change', (mode) => {
    if (mode !== 'visualizer') {
      const browserPlaying = isBrowserPlayingAudio();
      leaveTab(
        (mode === 'tuner'
          && TUNER_BACKGROUND_RELEASED
          && tunerBackgroundWanted(state(), { browserPlaying }))
        || (mode === 'now-playing'
          && nowPlayingVisualizerWanted(state(), { browserPlaying, reducedMotion: prefersReducedMotion() })),
      );
    }
  });
  leaveTab = (handoff = false) => {
    unsubscribe();
    leaveTab = null;
    release(handoff);
  };
}

export function visualizerMounted() { return visualizerHolder() === 'tab'; }
