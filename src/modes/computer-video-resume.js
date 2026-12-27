import { computerItemId, durationText, videoTitle } from '../lib/computer-catalog.js';
import { computerVideoResume } from '../lib/computer-play.js';
import { getState, subscribe } from '../lib/state.js';
import { onPartResumeChange } from '../lib/part-resume.js';

// A sibling of the poster button, or inside the title cell of a virtual row.
// Only the button changes on bookmark writes. Never redraw the list or cover.
export function bindVideoResume(host, entry, play, { row, focus = row, movieAction } = {}) {
  if (!host || entry?.kind !== 'video' || entry.ephemeral || entry.error || entry.missing || entry.offline) return;
  const doc = host.ownerDocument;
  const id = computerItemId(entry);
  const hint = 'Play from the beginning';
  let button;
  let mark;
  let watching;
  function remove() {
    if (!button) return;
    if (doc.activeElement === button) focus?.focus?.({ preventScroll: true });
    button.remove();
    button = null;
    if (row) {
      row.title = '';
      row.removeAttribute('aria-description');
    }
  }
  // Avoid reading storage for every other mounted film on transport changes.
  function refresh() {
    const state = getState();
    const active = state.startingVideoId === id || (state.isPlaying && state.currentItem?.id === id);
    if (active === watching) return;
    watching = active;
    if (watching) remove();
    else sync();
  }
  function sync(changed) {
    if (watching || (changed && changed !== id)) return;
    mark = computerVideoResume(entry);
    if (!mark) return remove();
    if (!button) {
      button = doc.createElement('button');
      button.type = 'button';
      button.className = 'computer-video-resume';
      if (movieAction) button.dataset.movieAction = movieAction;
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (mark && !(event.detail > 1)) play({ startAt: mark.startAt }, button);
      });
      button.addEventListener('dblclick', event => event.stopPropagation());
      // Keep Resume first in the row's tab order even when a bookmark
      // arrives after the EQ button has already been mounted.
      const eq = row && host.querySelector?.('.computer-eq-row');
      if (eq) host.insertBefore(button, eq);
      else host.append(button);
      if (row) {
        row.title = hint;
        row.setAttribute('aria-description', hint);
      }
    }
    const label = `Resume ${durationText(mark.position)}`;
    button.textContent = label;
    button.title = `${label} - ${videoTitle(entry)}`;
    button.setAttribute('aria-label', button.title);
  }
  refresh();
  const stops = [
    onPartResumeChange(sync),
    subscribe('current-item', refresh),
    subscribe('playing-change', refresh),
    subscribe('starting-video', refresh),
  ];
  return () => { for (const stop of stops) stop(); remove(); };
}
