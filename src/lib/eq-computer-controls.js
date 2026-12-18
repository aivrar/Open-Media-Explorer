import { loadComputerEqPins, loadEqState } from './eq-store.js';
import { resolveTargetPin } from './eq-computer-pins.js';
import { bindEqDrop, clearEqOnContext, closeEqQuickMenu, openEqQuickMenu } from './eq-quick-menu.js';
import { subscribe } from './state.js';

const targets = new WeakMap();
let snapshot;

// Virtual grids bind a window of cards/rows in one pass. Share a single
// profile copy across the pass, and never retain detached buttons.
function currentSettings() {
  if (!snapshot) {
    const pins = loadComputerEqPins();
    snapshot = { pins, eq: Object.keys(pins).length ? loadEqState() : null };
    queueMicrotask(() => { snapshot = null; });
  }
  return snapshot;
}

function paint(button) {
  const target = targets.get(button);
  if (!target) return;
  const { pins, eq } = currentSettings();
  const pin = eq && resolveTargetPin(target, pins, eq);
  button.classList.toggle('is-pinned', Boolean(pin?.direct));
  button.classList.toggle('is-inherited', Boolean(pin && !pin.direct));
  button.title = pin ? 'EQ: ' + pin.preset.name + (pin.direct ? ' (right-click to clear)' : ' (from ' + pin.label + ')')
    : 'Pin EQ to ' + target.name;
  button.setAttribute('aria-label', pin ? target.name + ', ' + button.title : button.title);
}

subscribe('eq-change', () => {
  snapshot = null;
  for (const button of globalThis.document?.querySelectorAll?.('.computer-eq') || []) paint(button);
});

export function computerEqControl(node, host, target, variant = '') {
  const button = host.ownerDocument.createElement('button');
  button.type = 'button';
  button.className = 'btn computer-eq' + (variant ? ' computer-eq-' + variant : '');
  if (variant !== 'row') button.textContent = 'EQ';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (button.getAttribute('aria-expanded') === 'true') closeEqQuickMenu({ restoreFocus: true });
    else openEqQuickMenu(button, { target: targets.get(button) });
  });
  button.addEventListener('contextmenu', event => clearEqOnContext(event, targets.get(button)));
  button.addEventListener('dblclick', event => event.stopPropagation());
  const syncDropZone = bindEqDrop(node, () => targets.get(button));
  function update(next) {
    const changed = targets.get(button)?.id !== next?.id;
    if (changed && button.getAttribute('aria-expanded') === 'true') closeEqQuickMenu();
    targets.set(button, next);
    if (changed) syncDropZone();
    button.hidden = !next;
    if (!next) return;
    if (button.parentElement !== host) host.append(button);
    paint(button);
  }
  update(target);
  return update;
}
