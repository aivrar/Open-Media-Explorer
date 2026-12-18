// Reveal an indexed local file from either player-bar control. The library
// can still be loading when a file starts playing from a saved playlist.
import { isComputerItem } from './item-model.js';

export const PLAYER_LOCATE_LABEL = 'Show in Computer';

export function bindPlayerLocate({
  doc = document, getCurrentItem, subscribe, library, canLocate = () => true, onLocate,
} = {}) {
  const art = doc.querySelector?.('#player-bar .player-art-box');
  const title = doc.getElementById?.('player-title');
  if (!art || !title || typeof onLocate !== 'function') return { sync() {}, destroy() {} };
  let on = false;
  let snapshot = library?.getComputerLibrary();

  function setEnabled(next) {
    if (next === on) return;
    on = next;
    for (const node of [art, title]) {
      node.classList.toggle('is-locatable', on);
      if (on) {
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        // The title's visible text supplies its accessible name.
        node.setAttribute(node === art ? 'aria-label' : 'aria-description', PLAYER_LOCATE_LABEL);
      } else if (node === title && title.closest?.('#player-bar')?.classList?.contains?.('is-browser-playing')) {
        // The Browser leads the bar: its title is a button of its own.
        node.removeAttribute('aria-description');
      } else {
        for (const name of ['role', 'tabindex', node === art ? 'aria-label' : 'aria-description']) node.removeAttribute(name);
      }
    }
    if (on) art.setAttribute('title', PLAYER_LOCATE_LABEL);
    else art.removeAttribute('title');
  }

  function sync() {
    const item = getCurrentItem?.();
    const id = isComputerItem(item) && !item._extra?.computer?.ephemeral
      && typeof item.id === 'string' && item.id.startsWith('computer:')
      ? item.id.slice('computer:'.length) : '';
    setEnabled(Boolean(id) && canLocate() === true
      && (!snapshot?.loaded || snapshot.items.some((entry) => entry.id === id)));
  }

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  for (const node of [art, title]) {
    let press;
    let dragged = false;
    node.addEventListener('pointerdown', (event) => {
      press = { x: event.clientX, y: event.clientY };
      dragged = false;
    }, options);
    const moved = (event) => press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5;
    node.addEventListener('pointermove', (event) => {
      if (event.buttons && moved(event)) dragged = true;
    }, options);
    node.addEventListener('dragstart', () => { dragged = true; }, options);
    node.addEventListener('click', (event) => {
      const afterDrag = event.detail > 0 && (dragged || moved(event));
      press = null;
      sync();
      if (on && !event.defaultPrevented && !afterDrag) onLocate(getCurrentItem());
    }, options);
    node.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.target !== node || event.altKey || event.ctrlKey || event.metaKey
          || event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) return;
      sync();
      if (!on) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onLocate(getCurrentItem());
    }, options);
  }
  const unsubscribe = [
    subscribe?.('current-item', sync),
    subscribe?.('settings-change', sync),
    library?.subscribeComputerLibrary((next) => {
      const changed = next.items !== snapshot?.items || next.loaded !== snapshot?.loaded;
      snapshot = next;
      if (changed) sync();
    }),
  ];
  sync();
  return {
    sync,
    destroy() {
      listeners.abort();
      setEnabled(false);
      for (const off of unsubscribe) off?.();
    },
  };
}
