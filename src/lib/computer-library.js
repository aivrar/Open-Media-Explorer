import {
  forgetMissingComputerArt, getComputerArtEpoch, purgeComputerArtworkCaches, purgeComputerArtworkFor,
} from './artwork.js';
import { audiobooksOf, booksOf, prepareEntrySearch } from './computer-catalog.js';
import { moveComputerTrackPrefs } from './computer-track-prefs.js';
import { hasBookBookmarks, moveComputerBookBookmarks, reconcileBookBookmarks } from './book-bookmarks.js';
import { moveComputerBookNotes } from './book-notes.js';
import { applyComputerMoves, moveComputerResumeMarks } from './part-resume.js';
import { playerActions } from './player-actions.js';
import { emit, getState, moveComputerStars } from './state.js';
import { hasTrackGain, sameLoudnessFile } from './computer-levelling.js';
import {
  cancelComputerScan, computerStatus, loadComputerLibrary, startComputerScan,
} from './computer-client.js';

const MOVE_LIMIT = 2_000;
const POLL_MS = 1_500;
const STATUS_UNKNOWN = 'Scan status is not available.';
const LIBRARY_INTERVAL_MS = 5_000;
const REBUILD_INTERVAL_MULTIPLIER = 20;
const ARTWORK_FIELDS = ['size', 'mtime', 'art', 'art_ver', 'has_cover', 'folder_art', 'cover_stream', 'error'];

function equalFields(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && equalFields(a[key], b[key]));
}

function reuseEntries(previous, items, sameGeneration) {
  const byId = new Map(previous.map((entry) => [entry.id, entry]));
  let changed = items.length !== previous.length;
  const next = items.map((entry, index) => {
    const old = byId.get(entry.id);
    const reused = old && ((sameGeneration && entry.revision != null && entry.revision === old.revision) || equalFields(old, entry)) ? old : entry;
    changed ||= reused !== previous[index];
    return reused;
  });
  return changed ? next : previous;
}

function applyDelta(previous, { items, removed }) {
  const byId = new Map(previous.map((entry) => [entry.id, entry]));
  let changed = false;
  for (const id of removed || []) changed = byId.delete(id) || changed;
  for (const entry of items) {
    if (equalFields(byId.get(entry.id), entry)) continue;
    byId.set(entry.id, entry);
    changed = true;
  }
  return changed ? [...byId.values()] : previous;
}

const splitPath = (value) => String(value || '').replaceAll('\\', '/').split('/').filter(Boolean);
const dirOf = (entry) => [entry.folder, ...splitPath(entry.rel).slice(0, -1)];

function inScope(entry, { folderId, subdir }) {
  if (entry.folder !== folderId) return false;
  const prefix = splitPath(subdir);
  if (!prefix.length) return true;
  const dir = splitPath(entry.rel).slice(0, -1);
  return prefix.length <= dir.length && prefix.every((part, index) => part.toLowerCase() === dir[index].toLowerCase());
}

/**
 * What a library refresh did to Computer pictures: the files whose picture
 * may have changed and the folders whose picture may have changed. A scoped
 * manual rescan also refreshes every picture inside the rescanned folders.
 */
function artworkChanges(previous, items, scopes = []) {
  const ids = new Set();
  const dirs = [];
  const seenDirs = new Set();
  const changed = (entry) => {
    ids.add(entry.id);
    const dir = dirOf(entry);
    const key = JSON.stringify(dir);
    if (!seenDirs.has(key)) {
      seenDirs.add(key);
      dirs.push(dir);
    }
  };
  if (items !== previous) {
    const before = new Map(previous.map((entry) => [entry.id, entry]));
    for (const entry of items) {
      const old = before.get(entry.id);
      before.delete(entry.id);
      if (old === entry) continue;
      if (!old || ARTWORK_FIELDS.some((key) => !equalFields(old[key], entry[key]))
          || old.folder !== entry.folder || old.rel !== entry.rel) {
        changed(entry);
        if (old) changed(old);
      }
    }
    for (const old of before.values()) changed(old);
  }
  if (scopes.length) {
    for (const list of [previous, items]) {
      for (const entry of list) {
        if (scopes.some((scope) => inScope(entry, scope))) ids.add(entry.id);
      }
    }
  }
  const subtrees = scopes.map(({ folderId, subdir }) => [folderId, ...splitPath(subdir)]);
  return { ids, subtrees, dirs };
}

function sameArtwork(a, b) {
  return a === b || Boolean(a && b && a.folder === b.folder && a.rel === b.rel
    && ARTWORK_FIELDS.every(key => equalFields(a[key], b[key])));
}

function invalidateArtwork(state, changes) {
  const before = getComputerArtEpoch();
  if (!purgeComputerArtworkFor(changes)) return {};
  // The purge history is bounded. Overflow is a full refresh.
  return {
    artGeneration: state.artGeneration + 1,
    artChange: getComputerArtEpoch() === before ? changes : state.artChange,
  };
}

function newFullMoves(previous, incoming) {
  // A full answer repeats the server's recent move history. Its prefix can
  // overlap the tail we've seen, including when the server trims its window.
  for (let count = Math.min(previous.length, incoming.length); count > 0; count--) {
    const start = previous.length - count;
    let index = 0;
    while (index < count && previous[start + index][0] === incoming[index][0]
        && previous[start + index][1] === incoming[index][1]) index++;
    if (index === count) return incoming.slice(count);
  }
  return incoming;
}

export function createComputerLibrary({
  computerStatus: readStatus = computerStatus,
  loadComputerLibrary: readLibrary = loadComputerLibrary,
  startComputerScan: startScan = startComputerScan,
  cancelComputerScan: cancelScan = cancelComputerScan,
  setTimeout: setTimer = globalThis.setTimeout,
  clearTimeout: clearTimer = globalThis.clearTimeout,
  now = () => performance.now(),
} = {}) {
  let state = { generation: null, revision: null, artGeneration: 0, artChange: null, items: [], folders: [], moved: [], missingFiles: new Set(), status: null, loaded: false, error: '' };
  const listeners = new Set();
  const errors = new Map();
  const pendingLoudness = new Map();
  const missingRescans = new Map();
  let session = null;
  let preload = null;
  let viewOpen = false;
  let manualRescanPending = false;
  // The folders a pending manual rescan covers; null means every folder.
  let manualRescanScopes = null;
  let manualScanSeq = 0;
  let staleOnClose = false;
  let firstScan = true;
  let scanRunning = false;
  let statusFailures = 0;
  let finishRefresh = null;
  let lastFetch = -Infinity;
  let lastRebuildMs = 0;

  function closeSession(scope = session) {
    if (!scope || session !== scope) return;
    if (scanRunning || finishRefresh || scope.library) staleOnClose = true;
    session = null;
    viewOpen = false;
    manualRescanPending = false;
    manualRescanScopes = null;
    if (scope.timer != null) clearTimer(scope.timer);
    scope.controller.abort();
  }

  function closeDetachedIfIdle(scope) {
    if (!viewOpen && session === scope && !scanRunning && !finishRefresh && !manualRescanPending && !scope.library && !scope.statusPending) {
      closeSession(scope);
    }
  }

  let entriesById = new Map();
  function publish(update, moves = []) {
    const prevItems = state.items;
    const prevArtGen = state.artGeneration;
    if (update.items && update.items !== state.items) prepareEntrySearch(update.items);
    state = {
      ...state, ...update, error: errors.get('status') === STATUS_UNKNOWN
        ? STATUS_UNKNOWN : errors.values().next().value || '',
    };
    let starsChanged = false;
    let byId = null;
    if (moves.length) {
      byId = new Map(state.items.map((entry) => [entry.id, entry]));
      moveComputerResumeMarks(moves);
      moveComputerBookBookmarks(moves);
      moveComputerBookNotes(moves);
      moveComputerTrackPrefs(moves);
      starsChanged = moveComputerStars(moves);
      // The queue normally commits all staged bookmark and preference moves.
      // A catalog can also refresh before the player has bound its controls.
      if (playerActions) playerActions.followComputerPlaybackMoves(moves, byId);
      else applyComputerMoves(moves, byId);
    }
    if (state.items !== prevItems && hasBookBookmarks()) reconcileBookBookmarks(booksOf(audiobooksOf(state.items)));
    if (state.items !== prevItems || state.artGeneration !== prevArtGen) {
      byId ||= new Map(state.items.map((entry) => [entry.id, entry]));
      entriesById = byId;
      playerActions?.syncComputerPlaybackLibrary(byId, state.artGeneration);
    }
    for (const listener of listeners) {
      try { listener(state); }
      catch (error) { console.error('Computer library listener failed:', error); }
    }
    if (starsChanged) emit('favorites-change', getState().favorites);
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

  function missingAfterRefresh(items) {
    if (!state.missingFiles.size) return state.missingFiles;
    const stillMissing = new Set(state.missingFiles);
    for (const entry of items) stillMissing.delete(entry.id);
    return stillMissing.size === state.missingFiles.size ? state.missingFiles : stillMissing;
  }

  function withLoudness(entry, fromLibrary = false) {
    const pending = pendingLoudness.get(entry.id);
    if (!pending) return entry;
    if (!sameLoudnessFile(entry, pending.entry) || hasTrackGain(entry)) {
      if (fromLibrary) pendingLoudness.delete(entry.id);
      return entry;
    }
    return { ...entry, ...pending.fields };
  }

  function fetchLibrary(scope, full = false) {
    const final = finishRefresh;
    full ||= final !== null;
    const folderVersion = scope.folderVersion;
    const active = scope.library;
    if (active) {
      // A download started before the scan ended cannot be the final refresh.
      active.followUp ||= (final !== null && final !== active.final)
        || (manualRescanPending && !scanRunning && !scope.statusPending && manualScanSeq !== active.manualVersion);
      active.fullFollowUp ||= full && (!active.full || folderVersion !== active.folderVersion || active.followUp);
      return active.promise;
    }
    lastFetch = now();
    const baseRevision = full ? null : state.revision;
    const generation = state.generation;
    const statusGeneration = state.status?.generation;
    const job = { final, full: baseRevision == null, folderVersion, manualVersion: manualScanSeq };
    scope.library = job;
    job.promise = request(scope, 'library', (options) => readLibrary(baseRevision, { ...options, generation }), (data) => {
      // A play-time probe can publish newer artwork while any snapshot is
      // in flight. Drop that snapshot (including full responses) before it
      // can roll back the probe and trigger a second round of invalidation.
      if (scope.folderVersion !== folderVersion || job.playedEntryChanged) return;
      const currentStatusGeneration = state.status?.generation;
      if (currentStatusGeneration != null && currentStatusGeneration !== statusGeneration
          && data.generation !== currentStatusGeneration) {
        job.fullFollowUp = true;
        return;
      }
      const sameGeneration = (data.generation ?? null) === state.generation;
      if (data.delta || data.unchanged) {
        if (baseRevision == null) throw new Error('The Computer library could not be updated.');
        if (!sameGeneration || baseRevision !== state.revision || job.fullFollowUp) {
          job.fullFollowUp = true;
          return;
        }
      }
      const isManualFinish = manualRescanPending && !scanRunning && !scope.statusPending
        && job.full && job.manualVersion === manualScanSeq;
      const manualScopes = isManualFinish ? manualRescanScopes : [];
      if (finishRefresh === final) finishRefresh = null;
      if (isManualFinish) {
        manualRescanPending = false;
        manualRescanScopes = null;
      }
      staleOnClose = false;
      // Only a new library, Rescan all or a purge forgets every picture. A
      // folder rescan or a live change forgets the pictures it touched, so
      // the cards of every other folder keep their thumbnails.
      const purgeAll = !sameGeneration || !state.loaded || (isManualFinish && manualScopes == null);
      if (purgeAll) purgeComputerArtworkCaches();
      // A picture that was missing may be there now (a drive came back).
      else if (data.revision !== state.revision || isManualFinish) forgetMissingComputerArt();
      const started = now();
      let items = state.items;
      if (!data.unchanged) {
        for (const id of data.removed || []) pendingLoudness.delete(id);
        const incoming = pendingLoudness.size ? data.items.map((entry) => withLoudness(entry, true)) : data.items;
        items = data.delta ? applyDelta(items, { ...data, items: incoming })
          : reuseEntries(items, incoming, sameGeneration);
        if (!data.delta && pendingLoudness.size) {
          const ids = new Set(incoming.map(({ id }) => id));
          for (const id of pendingLoudness.keys()) {
            if (!ids.has(id)) pendingLoudness.delete(id);
          }
        }
      }
      const folders = data.folders == null || equalFields(state.folders, data.folders) ? state.folders : data.folders;
      const rebuilt = items !== state.items || folders !== state.folders;
      // artGeneration still moves for every picture change, so Now Playing and
      // the player look again; their keys only change for forgotten pictures.
      // artChange names the pictures when the change is scoped, so the
      // Computer grids refresh just those cards.
      let artwork = {};
      if (purgeAll) artwork = { artGeneration: state.artGeneration + 1 };
      else if (manualScopes.length || items !== state.items) {
        artwork = invalidateArtwork(state, artworkChanges(state.items, items, manualScopes));
      }
      const history = sameGeneration ? state.moved : [];
      const incomingMoves = data.moved ?? [];
      const moves = data.delta ? incomingMoves : newFullMoves(history, incomingMoves);
      const moved = moves.length ? [...history, ...moves].slice(-MOVE_LIMIT) : history;
      publish({
        generation: data.generation ?? null, revision: data.revision, ...artwork, items, folders, moved,
        missingFiles: missingAfterRefresh(items), loaded: true,
      }, moves);
      if (rebuilt) lastRebuildMs = now() - started;
    }).finally(() => {
      scope.library = null;
      if ((session === scope || preload === scope) && (job.followUp || job.fullFollowUp)) {
        return fetchLibrary(scope, job.fullFollowUp);
      }
      closeDetachedIfIdle(scope);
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

  function hasIndexedLibrary() {
    return state.loaded && state.items.length > 0;
  }

  async function updateStatus(scope, action, target) {
    const initialFetch = !state.loaded && (action === 'open' || action === 'retry')
      ? fetchLibrary(scope) : null;

    const openNeedsScan = action === 'open' && firstScan && !hasIndexedLibrary();
    if (action === 'open' && hasIndexedLibrary()) firstScan = false;
    const starting = action === 'start' || (action === 'retry' && errors.has('start')) || openNeedsScan;
    const cancelling = action === 'cancel' || (action === 'retry' && errors.has('cancel'));
    let ok;
    if (starting || cancelling) {
      if (!cancelling) {
        if (action !== 'retry') scope.lastScan = target;
        if (scope.lastScan?.manual || (!scope.lastScan?.folderId && !scope.lastScan?.folderIds?.length)) {
          firstScan = false;
        }
      }
      let receivedStatus = false;
      const runScanAction = cancelling ? cancelScan
        : (options) => startScan({ ...options, ...scope.lastScan });
      ok = await request(scope, cancelling ? 'cancel' : 'start', runScanAction, (status) => {
        receivedStatus = typeof status?.scanning === 'boolean';
        if (receivedStatus) applyStatus(status);
      });
      if (ok && !receivedStatus && session === scope) ok = await request(scope, 'status', readStatus, applyStatus);
      if (!ok && !viewOpen && !scope.actions.size && !scanRunning) {
        manualRescanPending = false;
        manualRescanScopes = null;
      }
    } else ok = await request(scope, 'status', readStatus, applyStatus);
    return { ok, initialFetch };
  }

  async function updateLibrary(scope, action, { ok, initialFetch }) {
    const elapsed = now() - lastFetch >= Math.max(LIBRARY_INTERVAL_MS, REBUILD_INTERVAL_MULTIPLIER * lastRebuildMs);
    const due = elapsed || (action !== 'poll' && !state.status?.scanning);
    const changed = state.status?.revision != null && state.status.revision !== state.revision;
    const restarted = state.loaded && state.status?.generation != null && state.status.generation !== state.generation;
    const manualDone = ok && manualRescanPending && !state.status?.scanning;
    const needed = ok && due && !initialFetch && (!state.loaded || changed || errors.has('library'));
    if (action === 'folders' || finishRefresh || manualDone || restarted || needed) {
      await fetchLibrary(scope, action === 'folders' || restarted || manualDone);
    } else await initialFetch;
    closeDetachedIfIdle(scope);
  }

  function run(scope, action, target) {
    if (session !== scope) return;
    if (scope.statusPending) {
      if (action === 'folders' || action === 'cancel' || action === 'start') {
        const key = JSON.stringify([action, target]);
        if (key !== scope.actionKey) scope.actions.set(key, [action, target]);
      }
      return scope.update;
    }
    if (scope.timer != null) {
      clearTimer(scope.timer);
      scope.timer = null;
    }
    scope.actionKey = JSON.stringify([action, target]);
    scope.statusPending = true;
    scope.update = Promise.resolve().then(() => {
      if (session === scope) return updateStatus(scope, action, target);
    }).then((result) => {
      scope.statusPending = false;
      if (session !== scope) return;
      // Keep polling and allow scan controls while the library is downloading.
      const next = scope.actions.keys().next().value;
      if (next) {
        const args = scope.actions.get(next);
        scope.actions.delete(next);
        run(scope, ...args);
      } else schedule(scope);
      return updateLibrary(scope, action, result);
    });
    return scope.update;
  }

  function act(action) {
    if (session) return run(session, action);
  }

  function newScope() {
    return { controller: new AbortController(), timer: null, library: null, folderVersion: 0, actions: new Map() };
  }

  function startScopedScan(target, { manual = true } = {}) {
    if (!session) {
      session = preload || newScope();
      preload = null;
    }
    if (manual) {
      const scopes = target.folderId ? [{ folderId: target.folderId, subdir: target.subdir || '' }]
        : target.folderIds?.length ? target.folderIds.map((folderId) => ({ folderId, subdir: '' })) : null;
      // Rescans that land before the first one finishes are refreshed together.
      if (!manualRescanPending) manualRescanScopes = scopes;
      else if (manualRescanScopes) manualRescanScopes = scopes ? [...manualRescanScopes, ...scopes] : null;
      manualRescanPending = true;
      manualScanSeq += 1;
    }
    return run(session, 'start', target);
  }

  function rescanFolder(folderId = '', subdir = '') {
    return startScopedScan(folderId ? { manual: true, folderId, subdir } : { manual: true });
  }

  function rescanFolders(folderIds = []) {
    const unique = [...new Set((Array.isArray(folderIds) ? folderIds : []).filter(Boolean))];
    if (!unique.length) return rescanFolder();
    if (unique.length === 1) return rescanFolder(unique[0]);
    return startScopedScan({ manual: true, folderIds: unique });
  }

  return {
    getComputerLibrary: () => state,
    entryById: id => entriesById.get(id),
    ensureComputerLibrary() {
      if (state.loaded && !staleOnClose) return;
      if (session) return fetchLibrary(session);
      if (preload) return preload.promise;
      // Library can read the snapshot without opening a scan session.
      const scope = preload = newScope();
      scope.promise = fetchLibrary(scope).finally(() => {
        if (preload === scope) preload = null;
      });
      return scope.promise;
    },
    subscribeComputerLibrary(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    openComputerLibrary() {
      if (session && viewOpen) return session.update;
      viewOpen = true;
      if (session) {
        if (hasIndexedLibrary()) {
          firstScan = false;
          return session.update;
        }
        return firstScan ? run(session, 'start') : session.update;
      }
      session = preload || newScope();
      preload = null;
      return act('open');
    },
    closeComputerLibrary({ keepActiveScan = false } = {}) {
      viewOpen = false;
      if (!session) return;
      if (keepActiveScan && manualRescanPending && (scanRunning || finishRefresh || session.library || session.statusPending)) {
        return;
      }
      closeSession(session);
    },
    notifyArtPurged() {
      purgeComputerArtworkCaches();
      publish({ artGeneration: state.artGeneration + 1 });
    },
    retry: () => act('retry'),
    refreshAvailability() {
      if (session && state.loaded) return fetchLibrary(session);
      if (state.loaded) staleOnClose = true;
    },
    markFileMissing(id, scope) {
      if (id && !state.missingFiles.has(id)) publish({ missingFiles: new Set([...state.missingFiles, id]) });
      if (scope?.folder) {
        const rel = scope.rel || '';
        const subdir = rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
        const key = JSON.stringify([scope.folder, subdir]);
        const time = now();
        for (const [recent, until] of missingRescans) {
          if (until <= time) missingRescans.delete(recent);
        }
        if (!missingRescans.has(key)) {
          missingRescans.set(key, time + 5_000);
          void startScopedScan({ manual: false, folderId: scope.folder, subdir }, { manual: false });
        }
        return;
      }
      if (session) void fetchLibrary(session);
    },
    acceptLoudness(entry, fields) {
      const index = state.items.findIndex((item) => item.id === entry.id);
      const row = state.items[index];
      if (row && (!sameLoudnessFile(row, entry) || hasTrackGain(row))) return;
      // A refresh already in flight can still carry the row from before the measurement.
      pendingLoudness.set(entry.id, { entry: row ?? entry, fields });
      if (row) publish({ items: state.items.with(index, { ...row, ...fields }) });
    },
    acceptPlayedEntry(id, entry, beforeProbe) {
      if (entry) entry = withLoudness(entry);
      const missingFiles = new Set(state.missingFiles);
      missingFiles.delete(id);
      const index = entry ? state.items.findIndex((item) => item.id === id) : -1;
      // The probe response can arrive after a newer scan response for this
      // file. Keep the scan's artwork until the next server snapshot settles it.
      if (index >= 0 && beforeProbe && !sameArtwork(beforeProbe, state.items[index])
          && !sameArtwork(entry, state.items[index])) {
        if (session || preload) void fetchLibrary(session || preload, true);
        return;
      }
      const items = index < 0 || equalFields(state.items[index], entry)
        ? state.items : state.items.with(index, entry);
      if (items !== state.items || missingFiles.size !== state.missingFiles.size) {
        let artwork = {};
        if (items !== state.items) {
          // Opening a file can re-probe it before the next scan. Invalidate
          // exactly the same file and ancestor covers as a one-file delta.
          artwork = invalidateArtwork(state, artworkChanges([state.items[index]], [entry]));
          const job = (session || preload)?.library;
          if (job) {
            job.playedEntryChanged = true;
            job.fullFollowUp = true;
          }
        }
        publish({ items, missingFiles, ...artwork });
      }
    },
    rescan: () => rescanFolder(),
    rescanFolder,
    rescanFolders,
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
  getComputerLibrary, subscribeComputerLibrary, openComputerLibrary, closeComputerLibrary, notifyArtPurged,
} = computerLibrary;
