// Measure the footer itself so font metrics, extra actions and the Picture
// button all contribute their actual width. The trials finish before paint.
// Observer callbacks are coalesced into one animation frame, so a burst of
// clock, status and attribute changes costs one measuring pass, not several
// back-to-back forced layouts. Without requestAnimationFrame (unit tests,
// old hosts) the fit runs synchronously.
export function bindPlayerBarFit(bar, {
  ResizeObserver, MutationObserver,
  requestAnimationFrame: raf, cancelAnimationFrame: caf,
} = globalThis) {
  const steps = ['meter', 'time', 'record', 'eq'];
  let previousWidth;
  let frame = 0;
  let pending = false;
  let forceFit = false;
  let disposed = false;
  const root = bar.ownerDocument?.documentElement;

  function syncAppLayout() {
    globalThis.document?.getElementById?.('app')?.classList?.toggle('player-stacked', bar.dataset.fit === 'stack');
  }

  function measureCenteredControls() {
    // Measure while all tracks still have their intrinsic widths. Include
    // optional part/shuffle buttons beyond the four core transport buttons.
    const play = bar.querySelector('#player-play').getBoundingClientRect();
    const skip = bar.querySelector('#player-skip-forward:not([hidden])');
    const end = (skip || bar.querySelector('#player-stop')).getBoundingClientRect();
    const center = (play.left + end.right) / 2;
    const controls = bar.querySelector('.player-controls').getBoundingClientRect();
    const volume = bar.querySelector('.player-volume').getBoundingClientRect();
    bar.style.setProperty('--player-center-tail', (controls.right - center + volume.width) + 'px');
  }

  function fit() {
    const width = bar.getBoundingClientRect().width;
    previousWidth = width;
    if (!width || bar.hidden || bar.classList.contains('is-capture-only')) {
      delete bar.dataset.fit;
      syncAppLayout();
      return;
    }
    bar.dataset.measuring = '';
    let result = 'stack';
    const trackStep = bar.querySelector('.player-track-button:not([hidden])') ? ['tracks'] : [];
    for (const step of ['full', ...trackStep, ...steps]) {
      bar.dataset.fit = step;
      if (bar.getBoundingClientRect().width <= width) {
        result = step;
        break;
      }
    }
    if (root?.dataset.chromeCenterPlayerControls === 'on' && result !== 'stack') measureCenteredControls();
    delete bar.dataset.measuring;
    bar.dataset.fit = result;
    syncAppLayout();
  }
  function flush() {
    frame = 0;
    pending = false;
    if (disposed) return;
    const force = forceFit;
    forceFit = false;
    if (!force && bar.getBoundingClientRect().width === previousWidth) return;
    fit();
  }
  function schedule(force) {
    if (force) forceFit = true;
    if (pending) return;
    pending = true;
    if (typeof raf !== 'function') {
      flush();
      return;
    }
    frame = raf(flush);
  }
  const resize = new ResizeObserver(() => schedule(false));
  resize.observe(bar);
  const changes = new MutationObserver(records => {
    // The fixed-width clock, volume readout and progress indicators update
    // during playback. Only structural or width-changing updates need a fit.
    const affectsWidth = records.some(({ target, type, attributeName, oldValue }) => {
      if (type === 'attributes') return target.getAttribute(attributeName) !== oldValue;
      const element = target.nodeType === 3 ? target.parentElement : target;
      return element.closest('.player-actions, .player-controls');
    });
    if (affectsWidth) schedule(true);
  });
  changes.observe(bar, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['hidden', 'inert', 'class', 'data-state', 'data-shuffle-scope-label'],
    childList: true, characterData: true });
  // Wide waveform redistributes the same footer width between controls.
  if (bar.parentElement) changes.observe(bar.parentElement, {
    attributes: true, attributeOldValue: true, attributeFilter: ['data-wide-waveform'],
  });
  // Locking a layout can reveal or hide actions without resizing the footer.
  if (root) changes.observe(root, {
    attributes: true, attributeOldValue: true,
    attributeFilter: ['data-chrome-player-eq', 'data-chrome-player-picture', 'data-chrome-center-player-controls'],
  });
  fit();
  return () => {
    disposed = true;
    if (frame && typeof caf === 'function') caf(frame);
    frame = 0;
    pending = false;
    changes.disconnect();
    resize.disconnect();
  };
}
