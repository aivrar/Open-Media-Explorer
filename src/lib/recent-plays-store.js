// Keep storage independent of state so a profile reset can also clear history
// before the player (which uses state to normalize items) has been loaded.
export const RECENT_PLAYS_KEY = 'worldmedia.recentplays.v1';
export const MAX_RECENT_PLAYS = 12;
export const RECENT_PLAYS_CLEAR_FAILED = 'Could not clear recently played history.';
let entries;
const listeners = new Set();

export class RecentPlaysClearError extends Error {
  constructor(otherFailure = '', options) {
    super(otherFailure ? otherFailure + ' ' + RECENT_PLAYS_CLEAR_FAILED : RECENT_PLAYS_CLEAR_FAILED, options);
    this.name = 'RecentPlaysClearError';
  }
}

export function recentPlayKey(item) {
  const file = item._extra?.computer;
  if (file?.cueStart != null) return item.id + ':cue:' + file.cueStart;
  if (file?.cueTrack != null) return item.id + ':track:' + file.cueTrack;
  return item.id;
}

export function loadRecentPlays(normalize) {
  if (entries) return entries;
  entries = [];
  try {
    const data = JSON.parse(globalThis.localStorage?.getItem(RECENT_PLAYS_KEY) || 'null');
    if (Array.isArray(data)) {
      for (const raw of data.slice(0, MAX_RECENT_PLAYS)) {
        const item = normalize(raw, { restart: true });
        if (item && !entries.some(other => recentPlayKey(other) === recentPlayKey(item))) entries.push(item);
      }
    }
  } catch { /* Unavailable or corrupt cache. */ }
  return entries;
}

export function saveRecentPlays(next) {
  try {
    if (next.length) globalThis.localStorage?.setItem(RECENT_PLAYS_KEY, JSON.stringify(next));
    else globalThis.localStorage?.removeItem(RECENT_PLAYS_KEY);
  } catch {
    // Playback can still be remembered in memory. A failed clear must leave
    // the list and its Clear button available for a retry.
    if (!next.length) return false;
  }
  entries = next;
  for (const fn of listeners) {
    try { fn(); } catch (error) { console.error('Recent plays listener failed', error); }
  }
  return true;
}

export function clearRecentPlays() { return saveRecentPlays([]); }

export function onRecentPlaysChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetRecentPlaysForTests() {
  entries = undefined;
  listeners.clear();
}
