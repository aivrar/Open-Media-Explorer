/**
 * Host the shared Visualizer as a dimmed layer behind a view (the Tuner,
 * Now Playing) while that view wants it. One controller per visit: it adds
 * its layer when wanted, follows the strength through the layer's opacity
 * only, waits a short grace when the sound merely stops (a new station picks
 * up again), and takes everything away, its listeners too, once the view's
 * mode is left. Leaving for a view that takes the live Visualizer over hands
 * it on (lib/visualizer-slot.js) instead of starting it again.
 */
import { getState, subscribe } from '../lib/state.js';
import { isBrowserPlayingAudio, subscribeBrowserState } from '../lib/browser-client.js';
import { TUNER_BACKGROUND_STOP_GRACE_MS } from '../lib/tuner-background.js';
import { showVisualizer } from './visualizer.js';

/**
 * @param root the view's root; the layer goes into it.
 * @param options
 *   owner       the slot owner name ('tuner', 'now-playing'; never 'tab').
 *   mode        the app mode the view lives in; any other mode detaches.
 *   layerClass  the layer's class name; activeClass goes on `root` while it shows.
 *   wanted      (appState, { browserPlaying }) => draw it now.
 *   armed       (appState) => only the sound stopped: wait the grace, do not stop at once.
 *   level       (appState) => the layer's opacity (0..1).
 *   insert      (root, layer) => put the layer in place (default: append).
 *   handoff     (appState, { browserPlaying }) => leaving hands the live Visualizer on.
 * Returns detach(); detach.refresh() checks again (a media query changed, say).
 */
export function attachVisualizerBackdrop(root, {
  owner,
  mode,
  layerClass,
  activeClass,
  wanted,
  armed = () => false,
  level = () => 1,
  insert = (host, layer) => host.append(layer),
  handoff = (appState) => appState.mode === 'visualizer',
  graceMs = TUNER_BACKGROUND_STOP_GRACE_MS,
  state = getState,
  on = subscribe,
  browserPlaying = isBrowserPlayingAudio,
  onBrowser = subscribeBrowserState,
  doc = globalThis.document,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(handle),
  ...visualizerOptions
} = {}) {
  if (!root || typeof wanted !== 'function') {
    const none = () => {};
    none.refresh = () => {};
    return none;
  }
  const subs = [];
  let layer = null;
  let release = null;
  let stopTimer = 0;
  let detached = false;

  function clearStop() {
    if (stopTimer) clearTimer(stopTimer);
    stopTimer = 0;
  }

  function stop(handingOff = false) {
    clearStop();
    release?.(handingOff);
    release = null;
    layer?.remove();
    layer = null;
    root.classList.remove(activeClass);
  }

  // How strongly it shows: only the layer's opacity follows a new level; the
  // Visualizer in it is not started again.
  function applyLevel() {
    if (!layer?.style) return;
    const opacity = String(level(state()));
    if (layer.style.opacity !== opacity) layer.style.opacity = opacity;
  }

  function start() {
    layer = doc.createElement('div');
    layer.className = layerClass;
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    applyLevel();
    root.classList.add(activeClass);
    insert(root, layer);
    release = showVisualizer(layer, owner, {
      ...visualizerOptions, state, on, doc,
      onError: () => stop(),
    });
  }

  const context = () => ({ browserPlaying: browserPlaying() === true });
  const isWanted = (appState) => wanted(appState, context());

  function update() {
    if (detached) return;
    const appState = state();
    // The view has gone: everything away, listeners too.
    if (appState.mode !== mode) { detach(Boolean(layer) && handoff(appState, context()) === true); return; }
    if (isWanted(appState)) {
      clearStop();
      if (!layer) start();
      else applyLevel();
      return;
    }
    if (!layer) return;
    // Only the sound stopped: a short wait, so a new station picks up again.
    if (armed(appState) === true) {
      if (!stopTimer) stopTimer = setTimer(() => { stopTimer = 0; stopUnlessWanted(); }, graceMs);
      return;
    }
    stop();
  }
  // After the wait: stop unless it is wanted again.
  function stopUnlessWanted() {
    if (detached) return;
    if (!isWanted(state()) || state().mode !== mode) stop();
  }

  function detach(handingOff = false) {
    if (detached) return;
    stop(handingOff);
    detached = true;
    while (subs.length) { try { subs.pop()(); } catch (_) {} }
  }

  subs.push(on('settings-change', update));
  subs.push(on('playing-change', update));
  subs.push(on('current-item', update));
  subs.push(on('mode-change', update));
  if (typeof onBrowser === 'function') {
    subs.push(onBrowser((next, prev) => {
      if (next.playing_audio !== prev?.playing_audio || next.muted !== prev?.muted) update();
    }));
  }
  update();
  const api = (handingOff = false) => detach(handingOff === true);
  api.refresh = update;
  return api;
}
