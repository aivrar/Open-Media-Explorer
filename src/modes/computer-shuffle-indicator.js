import { isComputerShuffleScopeActive, onComputerShuffleChange } from '../lib/computer-play.js';

// Only mounted rows subscribe. The scope getter follows a reindexed card.
export function bindShuffleIndicator(host, control, scope, item) {
  let badge;
  function sync() {
    const current = item();
    if (!isComputerShuffleScopeActive(scope(current))) {
      if (badge) {
        badge.remove();
        badge = null;
        control.removeAttribute('aria-description');
      }
      return;
    }
    if (!badge) {
      badge = host.ownerDocument.createElement('span');
      badge.className = 'computer-shuffle-indicator';
      badge.setAttribute('role', 'img');
      badge.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"'
        + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<path d="M3 6h2c6 0 8 12 14 12h2m-4-4 4 4-4 4M3 18h2c2 0 3.5-1.6 5-3.5M14 9.5C15.5 7.6 17 6 19 6h2m-4-4 4 4-4 4"/></svg>';
      host.append(badge);
    }
    badge.title = `Shuffling ${current.title}`;
    badge.setAttribute('aria-label', badge.title);
    control.setAttribute('aria-description', badge.title);
  }
  sync();
  const off = onComputerShuffleChange(sync);
  return {
    sync,
    dispose() {
      off();
      badge?.remove();
      if (badge) control.removeAttribute('aria-description');
    },
  };
}
