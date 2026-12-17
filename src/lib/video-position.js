import { getState, saveSettings, subscribe } from './state.js';

const positions = ['bottom-right', 'bottom-center', 'bottom-left'];

// Compare the dragged frame's center to the midpoints between snap targets.
// The grip is at the right edge, so snapping to the pointer itself would jump.
function snapPosition(center, viewport, width) {
  const step = Math.max(0, (viewport - width) / 2 - 16);
  const offset = center - viewport / 2;
  return positions[offset > step / 2 ? 0 : offset < -step / 2 ? 2 : 1];
}

export function bindVideoPosition(dock, button, onMove) {
  if (!dock || !button) return () => {};
  const saved = () => getState().settings.videoDockPosition || positions[0];
  const next = () => positions[(positions.indexOf(saved()) + 1) % positions.length];
  let drag = null;
  let suppressClick = false;

  function show(position) {
    if (dock.dataset.dockPosition === position) return;
    dock.dataset.dockPosition = position;
    onMove();
  }

  function sync() {
    if (!drag) show(saved());
    const label = 'Move video to ' + next().replace('-', ' ');
    button.setAttribute('aria-label', label);
    button.title = label + ' (or drag to snap)';
  }

  function start(event) {
    if (event.button !== 0 || event.isPrimary === false || drag) return;
    suppressClick = false;
    const { left, width } = dock.getBoundingClientRect();
    button.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, center: left + width / 2, width };
  }

  function move(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.target && Math.abs(dx) < 5) return;
    dock.classList.add('is-snapping');
    drag.target = snapPosition(drag.center + dx, window.innerWidth, drag.width);
    show(drag.target);
  }

  function finish(event, commit = false) {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
    if (commit) move(event);
    const { target, id } = drag;
    drag = null;
    if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
    dock.classList.remove('is-snapping');
    suppressClick = Boolean(target);
    if (commit && target && target !== saved()) saveSettings({ videoDockPosition: target });
    sync();
  }

  const events = {
    pointerdown: start, pointermove: move, pointerup: event => finish(event, true),
    pointercancel: finish, lostpointercapture: finish,
    click(event) {
      if (!suppressClick || !event.detail) saveSettings({ videoDockPosition: next() });
      suppressClick = false;
    },
  };
  const cancel = () => finish();
  const onKey = event => {
    if (drag && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  };
  const offSettings = subscribe('settings-change', sync);
  const offMode = subscribe('mode-change', cancel);
  for (const [type, handler] of Object.entries(events)) button.addEventListener(type, handler);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('fullscreenchange', cancel);
  window.addEventListener('resize', cancel);
  window.addEventListener('blur', cancel);
  button.addEventListener('blur', cancel);
  sync();
  return () => {
    cancel();
    offSettings();
    offMode();
    for (const [type, handler] of Object.entries(events)) button.removeEventListener(type, handler);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('fullscreenchange', cancel);
    window.removeEventListener('resize', cancel);
    window.removeEventListener('blur', cancel);
    button.removeEventListener('blur', cancel);
  };
}
