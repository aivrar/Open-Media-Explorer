import { clearMissingComputerArt } from './artwork.js';
import {
  cancelComputerScan, computerStatus, loadComputerLibrary, startComputerScan,
} from './computer-client.js';

const POLL_MS = 1_500;
const STATUS_UNKNOWN = 'Scan status is not available.';
const LIBRARY_INTERVAL_MS = 5_000;

export function createComputerLibrary({
  computerStatus: readStatus = computerStatus,
  loadComputerLibrary: readLibrary = loadComputerLibrary,
  startComputerScan: startScan = startComputerScan,
  cancelComputerScan: cancelScan = cancelComputerScan,
  setTimeout: setTimer = globalThis.setTimeout,
  clearTimeout: clearTimer = globalThis.clearTimeout,
  now = Date.now,
} = {}) {
  let state = { revision: null, items: [], folders: [], status: null, loaded: false, error: '' };
  const listeners = new Set();
  const errors = new Map();
  let session = null;
  let firstScan = true;
  let scanRunning = false;
  let statusFailures = 0;
  let finishRefresh = null;
  let lastFetch = -Infinity;

  function publish(update) {
    state = {
      ...state, ...update, error: errors.get('status') === STATUS_UNKNOWN
        ? STATUS_UNKNOWN : errors.values().next().value || '',
    };
    for (const listener of listeners) {
      try { listener(state); }
      catch (error) { console.error('Computer library listener failed:', error); }
    }
  }

  async function request(scope, kind, load, apply) {
    const { signal } = scope.controller;
    try {
      const data = await load({ signal });
      if (signal.aborted) return false;
      errors.delete(kind);
      apply(data);
      return true;
    } catch (error) {
      if (!signal.aborted) {
        const statusUnknown = kind === 'status' && scanRunning && ++statusFailures >= 3;
        errors.set(kind, statusUnknown ? STATUS_UNKNOWN : error?.message || 'The Computer library could not be updated.');
        publish(statusUnknown ? { status: null } : {});
      }
      return false;
    }
  }

  function fetchLibrary(scope, full = false) {
    const final = finishRefresh;
    const folderVersion = scope.folderVersion;
    const active = scope.library;
    if (active) {
      // A download started before the scan ended cannot be the final refresh.
      active.followUp ||= final !== null && final !== active.final;
      active.fullFollowUp ||= full && (!active.full || folderVersion !== active.folderVersion);
      return active.promise;
    }
    lastFetch = now();
    const job = { final, full, folderVersion };
    scope.library = job;
    job.promise = request(scope, 'library', (options) => readLibrary(full ? null : state.revision, options), (data) => {
      if (scope.folderVersion !== folderVersion) return;
      if (finishRefresh === final) finishRefresh = null;
      if (data.revision !== state.revision) clearMissingComputerArt();
      publish(data.unchanged ? { revision: data.revision } : {
        revision: data.revision, items: data.items, folders: data.folders, loaded: true,
      });
    }).finally(() => {
      scope.library = null;
      if (session === scope && (job.followUp || job.fullFollowUp)) {
        return fetchLibrary(scope, job.fullFollowUp);
      }
    });
    return job.promise;
  }

  function applyStatus(status) {
    if (scanRunning && !status.scanning) finishRefresh = {};
    scanRunning = status.scanning;
    statusFailures = 0;
    errors.delete('status');
    if (!status.scanning) errors.delete('cancel');
    publish({ status });
  }

  function schedule(scope) {
    if (session !== scope || !scanRunning) return;
    scope.timer = setTimer(() => {
      scope.timer = null;
      run(scope, 'poll');
    }, POLL_MS * 2 ** Math.min(3, Math.max(0, statusFailures - 1)));
  }

  async function updateStatus(scope, action) {
    const initialFetch = !state.loaded && (action === 'open' || action === 'retry')
      ? fetchLibrary(scope) : null;

    const starting = action === 'start' || (action === 'retry' && errors.has('start'))
      || (action === 'open' && firstScan);
    const cancelling = action === 'cancel' || (action === 'retry' && errors.has('cancel'));
    let ok;
    if (starting || cancelling) {
      if (!cancelling) {
        firstScan = false;
        scope.actions.delete('start');
      }
      let receivedStatus = false;
      ok = await request(scope, cancelling ? 'cancel' : 'start', cancelling ? cancelScan : startScan, (status) => {
        receivedStatus = typeof status?.scanning === 'boolean';
        if (receivedStatus) applyStatus(status);
      });
      if (ok && !receivedStatus && session === scope) ok = await request(scope, 'status', readStatus, applyStatus);
    } else ok = await request(scope, 'status', readStatus, applyStatus);
    return { ok, starting, initialFetch };
  }

  async function updateLibrary(scope, action, { ok, starting, initialFetch }) {
    const elapsed = now() - lastFetch >= LIBRARY_INTERVAL_MS;
    const due = elapsed || (action !== 'poll' && !(starting && state.status?.scanning));
    const changed = state.status?.revision != null && state.status.revision !== state.revision;
    const needed = ok && due && !initialFetch && (!state.loaded || changed || errors.has('library'));
    if (action === 'folders' || finishRefresh || needed) {
      await fetchLibrary(scope, action === 'folders');
    } else await initialFetch;
  }

  function run(scope, action) {
    if (session !== scope) return;
    if (scope.statusPending) {
      if (action === 'folders' || ((action === 'cancel' || action === 'start') && action !== scope.action)) {
        scope.actions.add(action);
      }
      return scope.update;
    }
    if (scope.timer != null) {
      clearTimer(scope.timer);
      scope.timer = null;
    }
    scope.action = action;
    scope.statusPending = true;
    scope.update = Promise.resolve().then(() => {
      if (session === scope) return updateStatus(scope, action);
    }).then((result) => {
      scope.statusPending = false;
      if (session !== scope) return;
      // Keep polling and allow scan controls while the library is downloading.
      const next = scope.actions.values().next().value;
      if (next) {
        scope.actions.delete(next);
        run(scope, next);
      } else schedule(scope);
      return updateLibrary(scope, action, result);
    });
    return scope.update;
  }

  function act(action) {
    if (session) return run(session, action);
  }

  return {
    getComputerLibrary: () => state,
    subscribeComputerLibrary(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    openComputerLibrary() {
      if (session) return session.update;
      session = {
        controller: new AbortController(), timer: null, library: null, folderVersion: 0, actions: new Set(),
      };
      return act('open');
    },
    closeComputerLibrary() {
      if (!session) return;
      const scope = session;
      session = null;
      if (scope.timer != null) clearTimer(scope.timer);
      scope.controller.abort();
    },
    retry: () => act('retry'),
    rescan: () => act('start'),
    cancel: () => act('cancel'),
    foldersChanged(folders) {
      if (!session) return;
      session.folderVersion++;
      publish({ folders });
      return act('folders');
    },
  };
}

export const computerLibrary = createComputerLibrary();
export const {
  getComputerLibrary, subscribeComputerLibrary, openComputerLibrary, closeComputerLibrary,
} = computerLibrary;
