import { clearFilmMetadataCache } from '../film-metadata.js';
import { controlRequest } from '../capture-client.js';
import { clearRecentPlays, RecentPlaysClearError, RECENT_PLAYS_CLEAR_FAILED } from '../recent-plays-store.js';

const CACHE_PURGE_FAILED = 'Could not purge disposable cache.';

export async function runCachePurge({ status, isCurrent = () => true, onPurged }) {
  if (status) status.textContent = 'Purging disposable cache...';
  try {
    const res = await purgeDisposableCache();
    if (!isCurrent()) return;
    onPurged(res);
    if (res.recentPlaysCleared === false && status) status.textContent = RECENT_PLAYS_CLEAR_FAILED;
  } catch (error) {
    if (isCurrent() && status) status.textContent = error instanceof RecentPlaysClearError ? error.message : CACHE_PURGE_FAILED;
  }
}

export async function purgeDisposableCache() {
  clearFilmMetadataCache();
  const recentPlaysCleared = clearRecentPlays();
  try {
    const result = await controlRequest('/api/v1/cache/purge', { method: 'POST', body: {} });
    return { ...result, recentPlaysCleared };
  } catch (cause) {
    if (recentPlaysCleared) throw cause;
    throw new RecentPlaysClearError(CACHE_PURGE_FAILED, { cause });
  }
}

export const CLEAR_CACHE_FAILED = 'Cleared in this window, but the saved copy in your data folder could not be cleared, so your favorites and settings could come back. Try Clear cache again before closing World Media.';

/**
 * Clear cache waits until the saved copy in the data folder is cleared too
 * (or the request fails or times out) before it reports done by closing
 * Settings; a failure stays visible as one plain line.
 */
export function bindClearCache({ button, status, confirmClear, clear, onDone, isDisposed = () => false }) {
  const label = button.textContent;
  let running = false;
  async function run() {
    if (running || !confirmClear()) return;
    running = true;
    button.disabled = true;
    button.textContent = 'Clearing\u2026';
    status.hidden = true;
    status.textContent = '';
    try {
      await clear();
      if (!isDisposed()) onDone();
    } catch (error) {
      if (isDisposed()) return;
      status.textContent = error instanceof RecentPlaysClearError ? error.message : CLEAR_CACHE_FAILED;
      status.dataset.state = 'error';
      status.hidden = false;
    } finally {
      running = false;
      if (!isDisposed()) {
        button.disabled = false;
        button.textContent = label;
      }
    }
  }
  button.addEventListener('click', () => { void run(); });
  return { run };
}
