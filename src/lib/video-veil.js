/**
 * The video dock's veil and full-screen control (index.html #video-dock).
 *
 * The veil (.video-veil) lies over the picture in two states, written only
 * by setVideoVeil:
 *
 * - data-veil="switching": one video replaces another (a TV channel change,
 *   the next film). Black at once; the last frame of the old picture, drawn
 *   on .video-veil-snapshot, fades to black over it. The app's mark shows
 *   only after VEIL_LOGO_DELAY_MS, so a quick change never flashes it. The
 *   first decoded frame of the new picture lifts the veil (revealOnFirstFrame,
 *   token-guarded so a channel passed while surfing cannot lift it). A
 *   failed start writes its message in the veil instead of a dead black box.
 * - data-veil="commercial": a see-through dark veil while the user sits out
 *   an advert on live TV. It is a button: a click anywhere restores.
 *
 * Nothing here runs a continuous animation: CSS transitions only, and timers
 * that end. prefers-reduced-motion: no snapshot fade, no logo delay.
 *
 * The full-screen control makes the dock (not the bare <video>) full screen,
 * so the dock's own buttons and the veil stay over the picture there.
 */

export const VEIL_LOGO_DELAY_MS = 250;
export const VEIL_FADE_MS = 220;
export const SNAPSHOT_FADE_MS = 200;
/** Without requestVideoFrameCallback: the longest wait for `playing`. */
export const FIRST_FRAME_FALLBACK_MS = 400;
/** With requestVideoFrameCallback: lifts the veil if no frame callback comes. */
export const FIRST_FRAME_SAFETY_MS = 2500;
/** Commercial: the volume is multiplied by this (-60%) while it lasts. */
export const COMMERCIAL_DUCK = 0.4;
export const COMMERCIAL_RAMP_MS = 200;
export const COMMERCIAL_PERCENT = Math.round((1 - COMMERCIAL_DUCK) * 100);
const RAMP_STEP_MS = 20;
const SNAPSHOT_MAX_WIDTH = 960;

export function prefersReducedMotion(win = globalThis.window) {
  try {
    return win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  } catch (_) {
    return false;
  }
}

/**
 * The one writer of the veil's look. `state`: 'switching', 'commercial' or
 * '' (lifted). A lifted veil keeps what it showed (data-veil-was, its mark
 * and message) so it fades out as it looked; the next state replaces them.
 */
export function setVideoVeil(veil, state, { message = '', logo = false } = {}) {
  if (!veil) return;
  const previous = veil.dataset.veil || '';
  if (!state) {
    if (!previous) return;
    delete veil.dataset.veil;
    veil.dataset.veilWas = previous;
    veil.setAttribute?.('aria-hidden', 'true');
    return;
  }
  veil.dataset.veil = state;
  delete veil.dataset.veilWas;
  veil.setAttribute?.('aria-hidden', 'false');
  const text = state === 'switching' ? String(message || '') : '';
  if (state === 'switching' && logo && !text) veil.dataset.veilLogo = 'true';
  else delete veil.dataset.veilLogo;
  if (text) veil.dataset.veilError = 'true';
  else delete veil.dataset.veilError;
  const node = veil.querySelector?.('.video-veil-message');
  if (node && node.textContent !== text) node.textContent = text;
}

/**
 * The veil of one dock. Every call is safe without a dock (unit tests, a
 * page without video): the state is still kept.
 */
export function createVideoVeil({ dock = null, video = null, reducedMotion = prefersReducedMotion } = {}) {
  const veil = dock?.querySelector?.('.video-veil') || null;
  const canvas = veil?.querySelector?.('.video-veil-snapshot') || null;
  let switching = false;
  let commercial = false;
  let message = '';
  let logo = false;
  let token = 0;
  let logoTimer = null;
  let frameTimer = null;
  let frameHandle = null;
  let onPlaying = null;

  function render() {
    setVideoVeil(veil, commercial ? 'commercial' : switching ? 'switching' : '', { message, logo });
  }

  function cancelLogo() {
    if (logoTimer !== null) clearTimeout(logoTimer);
    logoTimer = null;
  }

  function cancelFrameWait() {
    if (frameTimer !== null) clearTimeout(frameTimer);
    frameTimer = null;
    if (frameHandle !== null) {
      try { video?.cancelVideoFrameCallback?.(frameHandle); } catch (_) {}
      frameHandle = null;
    }
    if (onPlaying) video?.removeEventListener?.('playing', onPlaying);
    onPlaying = null;
  }

  function hideSnapshot() {
    canvas?.classList.remove('is-fading');
  }

  /** Draws the frame on screen now. A cross-origin frame only taints the
   *  canvas (it is never read back); any failure leaves the veil plain black. */
  function drawSnapshot() {
    if (!canvas || !video) return false;
    const width = Number(video.videoWidth);
    const height = Number(video.videoHeight);
    if (!(width > 0 && height > 0) || !(video.readyState >= 2) || video.hidden) return false;
    try {
      const scale = Math.min(1, SNAPSHOT_MAX_WIDTH / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext?.('2d');
      if (!context) return false;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const picture = video.ownerDocument?.defaultView?.getComputedStyle(video);
      if (picture) {
        canvas.style.objectFit = picture.objectFit;
        canvas.style.objectViewBox = picture.objectViewBox;
        canvas.style.filter = picture.filter;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function lift() {
    cancelFrameWait();
    cancelLogo();
    switching = false;
    render();
  }

  /** One video replaces another: call before the old one is cleared.
   *  Returns the switch's token. */
  function showSwitching() {
    token += 1;
    cancelFrameWait();
    const fresh = !switching;
    // A retry under a failed start's message: the message goes, the mark
    // comes back after its delay, and there is no old frame to fade.
    const afterError = !fresh && Boolean(message);
    switching = true;
    message = '';
    if (fresh || afterError) {
      cancelLogo();
      logo = false;
      const reduce = reducedMotion();
      hideSnapshot();
      if (fresh && !commercial && !reduce && drawSnapshot()) {
        void canvas.offsetWidth; // restart the fade
        canvas.classList.add('is-fading');
      }
      if (reduce) logo = true;
      else {
        logoTimer = setTimeout(() => {
          logoTimer = null;
          if (!switching) return;
          logo = true;
          render();
        }, VEIL_LOGO_DELAY_MS);
      }
    }
    render();
    return token;
  }

  /** The new picture has data: lift the veil on its first decoded frame. */
  function revealOnFirstFrame() {
    if (!switching) return false;
    if (frameTimer !== null) return true;
    const myToken = token;
    const done = () => {
      if (myToken !== token || !switching) return;
      lift();
    };
    if (typeof video?.requestVideoFrameCallback === 'function') {
      try {
        frameHandle = video.requestVideoFrameCallback(() => {
          if (myToken !== token) return;
          frameHandle = null;
          done();
        });
      } catch (_) {
        frameHandle = null;
      }
      if (frameHandle !== null) {
        frameTimer = setTimeout(done, FIRST_FRAME_SAFETY_MS);
        return true;
      }
    }
    if (!video || video.paused === false) {
      done();
      return true;
    }
    onPlaying = () => done();
    video.addEventListener?.('playing', onPlaying, { once: true });
    frameTimer = setTimeout(done, FIRST_FRAME_FALLBACK_MS);
    return true;
  }

  /** A start failed under the veil: its message replaces the mark. */
  function showError(text) {
    token += 1;
    cancelFrameWait();
    cancelLogo();
    hideSnapshot();
    switching = true;
    message = String(text || '');
    logo = false;
    render();
  }

  function setCommercial(on) {
    const next = on === true;
    if (next === commercial) return;
    commercial = next;
    if (next) hideSnapshot();
    render();
  }

  /** The video goes (Stop, audio only): no veil, the dock fades on its own. */
  function clear() {
    token += 1;
    commercial = false;
    message = '';
    hideSnapshot();
    lift();
  }

  return {
    showSwitching,
    revealOnFirstFrame,
    showError,
    setCommercial,
    clear,
    state: () => (commercial ? 'commercial' : switching ? 'switching' : ''),
    isSwitching: () => switching,
    hasLogo: () => logo,
    message: () => message,
    token: () => token,
  };
}

/**
 * Moves a value from `from` to `to` over `durationMs` (smoothstep), calling
 * onStep(value, last) every RAMP_STEP_MS; the last call has `to` exactly.
 * Returns a cancel function. A zero duration sets `to` at once.
 */
export function rampValue({ from, to, durationMs = COMMERCIAL_RAMP_MS, onStep, now = () => Date.now() }) {
  if (!(durationMs > 0) || from === to) {
    onStep(to, true);
    return () => {};
  }
  const start = now();
  let timer = null;
  let cancelled = false;
  const tick = () => {
    timer = null;
    if (cancelled) return;
    const t = Math.min(1, Math.max(0, (now() - start) / durationMs));
    const eased = t * t * (3 - 2 * t);
    onStep(t >= 1 ? to : from + (to - from) * eased, t >= 1);
    if (t < 1) timer = setTimeout(tick, RAMP_STEP_MS);
  };
  timer = setTimeout(tick, RAMP_STEP_MS);
  return () => {
    cancelled = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}

function typingTarget(target) {
  const tag = String(target?.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true;
}

/**
 * The dock's full-screen button (.video-fullscreen-btn), a double click on
 * the picture, and F while focus is in the dock. The native control is
 * switched off (controlslist="nofullscreen") so there is one full screen.
 */
export function bindDockFullscreen({ dock, button = null, video = null, doc = globalThis.document, onChange }) {
  if (!dock) return { sync() {}, toggle: async () => {}, isFullscreen: () => false, destroy() {} };
  const isFullscreen = () => doc?.fullscreenElement === dock;
  let pending = false;
  let destroyed = false;

  function sync() {
    const full = isFullscreen();
    dock.classList.toggle('is-fullscreen', full);
    if (button) {
      const label = full ? 'Exit full screen' : 'Full screen';
      button.setAttribute('aria-pressed', full ? 'true' : 'false');
      button.setAttribute('aria-label', label);
      button.title = label + ' (F)';
    }
    onChange?.();
  }

  async function toggle() {
    if (pending || destroyed || video?.hidden) return;
    pending = true;
    try {
      if (isFullscreen()) await doc.exitFullscreen?.();
      else {
        await dock.requestFullscreen?.({ navigationUI: 'hide' });
        if (video?.hidden) exitDockFullscreen(dock, doc);
      }
    } catch (_) {
      // Refused (no user gesture, policy): the dock stays as it was.
    } finally {
      pending = false;
      if (!destroyed) sync();
    }
  }

  const onClick = () => { void toggle(); };
  const onDoubleClick = (event) => {
    event.preventDefault?.();
    void toggle();
  };
  const onKey = (event) => {
    if (event.key !== 'f' && event.key !== 'F') return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented || event.repeat) return;
    if (typingTarget(event.target) || video?.hidden) return;
    event.preventDefault?.();
    void toggle();
  };
  button?.addEventListener?.('click', onClick);
  video?.addEventListener?.('dblclick', onDoubleClick);
  dock.addEventListener?.('keydown', onKey);
  doc?.addEventListener?.('fullscreenchange', sync);
  sync();
  return {
    sync, toggle, isFullscreen,
    destroy() {
      destroyed = true;
      button?.removeEventListener?.('click', onClick);
      video?.removeEventListener?.('dblclick', onDoubleClick);
      dock.removeEventListener?.('keydown', onKey);
      doc?.removeEventListener?.('fullscreenchange', sync);
    },
  };
}

/** Leaves full screen if the dock holds it (its video is going away). */
export function exitDockFullscreen(dock, doc = globalThis.document) {
  if (!dock || doc?.fullscreenElement !== dock) return;
  try {
    const done = doc.exitFullscreen?.();
    done?.catch?.(() => {});
  } catch (_) {}
}
