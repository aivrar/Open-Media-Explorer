/** Live TV commercial veil and transient volume ducking. */
import { $ } from './player-ui.js';
import { COMMERCIAL_DUCK, COMMERCIAL_PERCENT, COMMERCIAL_RAMP_MS, rampValue } from './video-veil.js';

export function createCommercialController(ctx) {
  const { shared, userVolume, mediaElements, getActiveEl, syncVolumeUi } = ctx;

  // Commercial (live TV only): the veil, and the volume multiplied by
  // COMMERCIAL_DUCK until the user restores it. Transient: the saved volume
  // (#player-volume, saveVolume) never holds the lowered level, and nothing of
  // it is kept across a restart. Mute is separate and left as it is.
  let commercialOn = false;
  let commercialDuck = 1;
  let cancelDuckRamp = null;
  let liveVideoShown = false;
  let commercialUiKey = '';

  /** Gives every element the user's volume times `factor`. During a
   *  sleep-timer fade the fade keeps the live volume; the level it puts back
   *  (data-pre-fade-vol) is updated instead, so the two never fight. */
  function applyDuck(factor) {
    commercialDuck = factor;
    const level = userVolume() * factor;
    for (const el of mediaElements()) {
      if (el.dataset?.preFadeVol) el.dataset.preFadeVol = String(level);
      else el.volume = level;
    }
  }

  function rampDuck(target, immediate) {
    if (commercialDuck === target && !cancelDuckRamp) return;
    cancelDuckRamp?.();
    cancelDuckRamp = null;
    const cancel = rampValue({
      from: commercialDuck,
      to: target,
      durationMs: immediate ? 0 : COMMERCIAL_RAMP_MS,
      onStep: (value, last) => {
        applyDuck(value);
        if (last) cancelDuckRamp = null;
      },
    });
    if (commercialDuck !== target) cancelDuckRamp = cancel;
  }

  function canUseCommercial() {
    return liveVideoShown && getActiveEl() === shared.elements.video && !shared.elements.video.hidden;
  }

  function syncCommercialButton() {
    const available = liveVideoShown || commercialOn;
    const fullscreen = Boolean(document.fullscreenElement);
    const key = `${available}:${commercialOn}:${fullscreen}`;
    if (key === commercialUiKey) return;
    commercialUiKey = key;
    $('video-dock')?.classList.toggle('is-live-video', available);
    const button = $('video-commercial-btn');
    if (!button) return;
    button.hidden = !available;
    button.setAttribute('aria-pressed', commercialOn ? 'true' : 'false');
    button.setAttribute('aria-label', commercialOn
      ? 'End commercial break: restore the picture and volume'
      : 'Commercial break: dim the picture and lower the volume');
    button.title = commercialOn
      ? `End commercial break${fullscreen ? '' : ' (Esc)'}`
      : `Commercial break: dim and lower the volume by ${COMMERCIAL_PERCENT}%`;
  }

  function showCommercialVeil(on) {
    const button = $('video-commercial-btn');
    const restore = $('video-dock')?.querySelector?.('.video-veil-restore');
    if (!on && restore && document.activeElement === restore) button?.focus?.({ preventScroll: true });
    shared.videoVeil.setCommercial(on);
    syncCommercialButton();
    syncVolumeUi();
  }

  /** Commercial on or off. On only while live video plays; `immediate` skips
   *  the 200 ms volume ramp (Stop, another item, audio only). */
  function setCommercial(on, { immediate = false } = {}) {
    const next = on === true;
    if (next && !commercialOn && !canUseCommercial()) return false;
    if (next !== commercialOn) {
      commercialOn = next;
      showCommercialVeil(next);
    }
    rampDuck(next ? COMMERCIAL_DUCK : 1, immediate);
    return commercialOn;
  }

  function toggleCommercial() {
    return setCommercial(!commercialOn);
  }

  function isCommercialActive() { return commercialOn; }

  /** The user moved the video's own volume during a commercial: it ends, and
   *  the level they chose is theirs (adopted by the caller), not lowered. */
  function endCommercialForUserVolume(el) {
    cancelDuckRamp?.();
    cancelDuckRamp = null;
    commercialDuck = 1;
    if (commercialOn) {
      commercialOn = false;
      showCommercialVeil(false);
    }
    for (const other of mediaElements()) {
      if (other !== el) other.volume = el.volume;
    }
  }

  function higherLayerOpen() {
    try {
      return Boolean(document.querySelector?.('.modal-backdrop, .category-menu, dialog[open], :popover-open'));
    } catch (_) {
      return false;
    }
  }

  // Escape ends a commercial, unless it belongs to something above the dock
  // (a dialog, a popover) or to leaving full screen.
  function onCommercialEscape(event) {
    if (event.key !== 'Escape' || !commercialOn || event.defaultPrevented) return;
    if (document.fullscreenElement || higherLayerOpen()) return;
    event.preventDefault?.();
    setCommercial(false);
  }

  function suppressTransportRepeat(event) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar')) {
      event.preventDefault();
    }
  }

  return {
    setCommercial, suppressTransportRepeat, syncCommercialButton, toggleCommercial, higherLayerOpen,
    onCommercialEscape, endCommercialForUserVolume, isCommercialActive,
    get duck() { return commercialDuck; },
    get active() { return commercialOn; },
    resetCommercialUi() { liveVideoShown = false; commercialUiKey = ''; },
    setLiveVideoShown(shown) { liveVideoShown = shown; syncCommercialButton(); },
    get liveVideoShown() { return liveVideoShown; },
  };
}
