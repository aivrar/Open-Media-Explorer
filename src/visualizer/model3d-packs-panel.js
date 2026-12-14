/**
 * 3D Model Packs: the "Get 3D Packs" button beside "Open .glb / .stl" in the
 * 3D Overlays section and the drawer it opens. The drawer lists the themed
 * packs of the app's GitHub release, downloads one into
 * WorldMediaWindows-data/models3d-packs/<pack folder>/ for Built-in (the
 * app's own server does the work: worldmedia_models3d_packs.py), shows its
 * progress with Cancel, and removes an installed pack.
 *
 *   Closed (the default)  nothing is asked: no request at start or while idle.
 *   Open                  the catalog is asked for once per opening (Refresh
 *                         asks GitHub again); while a download runs its
 *                         status is asked every MODEL3D_PACKS_POLL_MS, and
 *                         the asking stops as soon as it ends.
 *
 * A finished download or a removal calls onPacksChanged({ action, packId,
 * folder }) so the controller can show the folder's models at once.
 */

/** How often a running download is asked about (ms). */
export const MODEL3D_PACKS_POLL_MS = 400;
/** Status requests that may fail in a row before the drawer stops asking. */
export const MODEL3D_PACKS_POLL_FAILURES_MAX = 8;
/** Longest pack description shown on a card (characters). */
const DESCRIPTION_MAX = 160;
const MB = 1024 * 1024;
const BASE = '/api/v1/models3d-packs';

export const MODEL3D_PACKS_TEXT = Object.freeze({
  toggle: 'Get 3D Packs',
  toggleTitle: 'Download themed 3D model packs into Built-in',
  heading: '3D Model Packs',
  refresh: 'Refresh',
  refreshTitle: 'Ask GitHub for the latest 3D pack catalog',
  close: 'Close',
  closeTitle: 'Hide the 3D pack list',
  list: '3D model packs',
  loading: 'Loading 3D packs...',
  offline: 'Could not reach GitHub for the 3D pack catalog.',
  failed: 'The 3D pack catalog could not be loaded. Try Refresh.',
  empty: 'No 3D packs are available right now.',
  installed: 'Installed',
  updateBadge: 'Update available',
  download: 'Download',
  downloadTitle: (title) => `Download ${title} into Built-in`,
  update: 'Update',
  updateTitle: (title) => `Download the new version of ${title}`,
  remove: 'Remove',
  removeTitle: (title) => `Remove ${title} from Built-in (it can be downloaded again at any time)`,
  cancel: 'Cancel',
  cancelTitle: 'Stop this download',
  progress: 'Download progress',
  models: (count) => `${count} model${count === 1 ? '' : 's'}`,
  preparing: (title) => `Preparing ${title}...`,
  downloading: (title, done, total, pct) => (total
    ? `Downloading ${title}: ${done} / ${total} MB (${pct}%)`
    : `Downloading ${title}: ${done} MB`),
  verifying: (title) => `Verifying ${title}...`,
  extracting: (title) => `Extracting ${title}...`,
  done: (title) => `Installed ${title}. Ready in Built-in.`,
  removed: (title) => `Removed ${title} from Built-in.`,
  notRemoved: (title) => `${title} was not installed.`,
  canceled: 'Download canceled.',
  jobFailed: 'The download did not finish.',
  startFailed: 'The download could not start.',
  cancelFailed: 'The download could not be stopped.',
  removeFailed: 'The pack could not be removed.',
  lost: 'Lost track of the download. Try Refresh.',
  pack: 'This pack',
});

const IDLE_JOB = Object.freeze({
  state: 'idle', packId: '', title: '', phase: '', downloaded: 0, total: 0, percent: 0, error: '',
});
const JOB_STATES = new Set(['idle', 'running', 'done', 'cancelled', 'error']);

const finite = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0);
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** `bytes` in megabytes, one decimal ("27.5"); a few bytes show as 0.1. */
export function formatPackMb(bytes) {
  const size = finite(bytes);
  if (size <= 0) return '0.0';
  return Math.max(0.1, size / MB).toFixed(1);
}

/** The card's meta line: "4 models - 27.5 MB" (either part when known). */
export function packMetaText(count, bytes, describe = MODEL3D_PACKS_TEXT.models) {
  const parts = [];
  if (Number.isInteger(count) && count >= 0) parts.push(describe(count));
  if (finite(bytes) > 0) parts.push(`${formatPackMb(bytes)} MB`);
  return parts.join(' - ');
}

/** A job from the server, every field checked. */
export function normalizePackJob(job) {
  if (!job || typeof job !== 'object') return IDLE_JOB;
  const state = JOB_STATES.has(job.state) ? job.state : 'idle';
  const percent = Math.min(100, finite(job.percent));
  return {
    state,
    ...(text(job.jobId) ? { jobId: text(job.jobId) } : {}),
    packId: text(job.packId),
    title: text(job.title),
    phase: text(job.phase),
    downloaded: finite(job.downloaded),
    total: finite(job.total),
    percent,
    error: text(job.error),
  };
}

/** How far a running job is (0..100): its percent, else downloaded of total. */
function jobPercent(job) {
  if (job.percent > 0) return Math.round(job.percent);
  if (job.total > 0) return Math.min(100, Math.round((job.downloaded / job.total) * 100));
  return 0;
}

function normalizePack(pack) {
  const id = text(pack?.id);
  if (!id) return null;
  const count = Number(pack.count);
  return {
    id,
    folder: text(pack.folder),
    title: text(pack.title) || id,
    description: text(pack.description),
    preview: Array.isArray(pack.preview) ? pack.preview.map(text).filter(Boolean).slice(0, 8) : [],
    version: text(pack.version),
    count: Number.isInteger(count) && count >= 0 ? count : null,
    bytes: finite(pack.bytes),
    installed: pack.installed === true,
    installedVersion: text(pack.installedVersion),
    updateAvailable: pack.updateAvailable === true,
    folderInUse: pack.folderInUse === true,
  };
}

/** Normalizes the server's `installed` list ([{ id, ... }]) or map ({ id: { ... } }). */
function normalizeInstalled(value) {
  if (!value || typeof value !== 'object') return null;
  const out = Object.create(null);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const id = text(entry?.id);
      if (!id || typeof entry !== 'object') continue;
      out[id] = entry;
    }
    return out;
  }
  for (const [id, entry] of Object.entries(value)) {
    if (!id || !entry || typeof entry !== 'object') continue;
    out[id] = entry;
  }
  return out;
}

function shortText(value) {
  return value.length > DESCRIPTION_MAX ? `${value.slice(0, DESCRIPTION_MAX - 3).trimEnd()}...` : value;
}

/** The app's own server, token-checked, on a connection of its own. */
async function defaultRequest(path, { method = 'GET', body, signal } = {}) {
  const { controlRequest } = await import('../lib/capture-client.js');
  return controlRequest(path, {
    method, ...(body !== undefined ? { body } : {}), signal, ownConnection: true,
  });
}

function actOf(event) {
  let node = event?.target || null;
  for (let depth = 0; node && depth < 4; depth += 1) {
    if (typeof node.getAttribute?.('data-pack-act') === 'string') return node;
    node = node.parentNode || node.parentElement || null;
  }
  return null;
}

/**
 * @param {object} options
 * @param {Function} options.el  the panel's element maker (tag, class, attributes, text)
 * @param {Function} options.listen  adds a listener removed on destroy
 * @param {(change: { action: 'installed' | 'removed', packId, folder }) => void} [options.onPacksChanged]
 * @param {object} [options.deps]  request(path, { method, body, signal }),
 *        setTimeout, clearTimeout, pollMs (tests)
 */
export function createModel3dPacksDrawer(options) {
  return createPacksDrawer(BASE, MODEL3D_PACKS_TEXT, options);
}

/** Shared catalog, polling, actions and accessible controls for both Built-in sources. */
export function createPacksDrawer(base, T, {
  el, listen, onPacksChanged = () => {}, deps = {},
} = {}) {
  const request = deps?.request || defaultRequest;
  const setTimer = deps?.setTimeout || ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer = deps?.clearTimeout || ((id) => globalThis.clearTimeout(id));
  const pollMs = Number.isFinite(deps?.pollMs) ? deps.pollMs : MODEL3D_PACKS_POLL_MS;
  const makeAbort = () => (typeof AbortController === 'function' ? new AbortController() : null);

  /* ---- The elements ---- */
  const button = el('button', 'viz-btn viz-clip-go viz-3d-packs-toggle', {
    type: 'button', 'aria-expanded': 'false', title: T.toggleTitle,
  }, T.toggle);
  const drawer = el('div', 'viz-3d-packs-drawer', { role: 'region', 'aria-label': T.heading });
  drawer.hidden = true;
  const head = el('div', 'viz-3d-packs-head');
  const heading = el('span', 'viz-3d-packs-heading', { role: 'heading', 'aria-level': '5' }, T.heading);
  const refreshButton = el('button', 'viz-btn viz-clip-go viz-3d-packs-refresh', { type: 'button', title: T.refreshTitle }, T.refresh);
  const closeButton = el('button', 'viz-btn viz-clip-go viz-3d-packs-close', { type: 'button', title: T.closeTitle }, T.close);
  head.append(heading, refreshButton, closeButton);
  const status = el('p', 'viz-mood viz-3d-packs-status', { 'aria-live': 'polite' });
  status.hidden = true;
  const message = el('p', 'viz-mood viz-3d-packs-status viz-3d-packs-message', { 'aria-live': 'polite' });
  message.hidden = true;
  const jobBox = el('div', 'viz-3d-packs-job');
  jobBox.hidden = true;
  const jobText = el('p', 'viz-mood viz-3d-packs-job-text', { 'aria-live': 'polite' });
  const progress = el('div', 'viz-3d-packs-progress', {
    role: 'progressbar', 'aria-label': T.progress, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0',
  });
  const fill = el('div', 'viz-3d-packs-progress-fill');
  fill.style.width = '0%';
  progress.append(fill);
  const cancelButton = el('button', 'viz-btn viz-clip-go viz-3d-packs-cancel', { type: 'button', title: T.cancelTitle }, T.cancel);
  const jobRow = el('div', 'viz-3d-packs-job-row');
  jobRow.append(progress, cancelButton);
  jobBox.append(jobText, jobRow);
  const list = el('div', 'viz-3d-packs-list', { role: 'list', 'aria-label': T.list });
  list.hidden = true;
  drawer.append(head, status, jobBox, message, list);

  /* ---- State ---- */
  let opened = false;
  let destroyed = false;
  let loading = false;
  let packs = null; // the catalog's packs (null until read)
  let installedMap = null; // packId -> { folder, title, version, ... } (null until read)
  let offline = false;
  let loadError = '';
  let job = IDLE_JOB;
  let jobSeq = 0; // bumped whenever a job comes from a status or action answer
  let watching = false; // a download seen running: its end is reported
  let canceling = false;
  let busy = ''; // the pack an install or remove request is out for
  let note = { text: '', error: false };
  let pollTimer = null;
  let polling = false;
  let pollFailures = 0;
  let catalogAbort = null;
  let catalogToken = 0;
  let shownKey = '';
  const pending = new Set();
  const unlisten = [];
  const bind = (target, type, listener) => {
    listen(target, type, listener);
    unlisten.push(() => target.removeEventListener(type, listener));
  };

  const notify = (change) => {
    try { onPacksChanged(change); } catch (error) { console.error('Pack change could not be shown:', error); }
  };
  const setNote = (value, error = false) => { note = { text: value || '', error: Boolean(value) && error }; };
  const packOf = (id) => (packs || []).find((pack) => pack.id === id) || null;
  const titleOf = (id) => packOf(id)?.title || text(installedMap?.[id]?.title) || id || T.pack;
  const folderOf = (id) => packOf(id)?.folder || text(installedMap?.[id]?.folder) || '';

  /* ---- Polling a running download ---- */
  function stopPolling() {
    if (pollTimer !== null) clearTimer(pollTimer);
    pollTimer = null;
  }
  function schedulePoll() {
    if (destroyed || pollTimer !== null || polling) return;
    pollTimer = setTimer(poll, pollMs);
  }
  function poll() {
    pollTimer = null;
    if (destroyed || job.state !== 'running') return;
    polling = true;
    const seq = jobSeq;
    const controller = makeAbort();
    if (controller) pending.add(controller);
    Promise.resolve()
      .then(() => request(`${base}/status`, { signal: controller?.signal }))
      .then((data) => {
        polling = false;
        if (destroyed) return;
        if (seq !== jobSeq) {
          // A cancel or a new install answered while this request was in flight.
          if (job.state === 'running') schedulePoll();
          return;
        }
        pollFailures = 0;
        const map = normalizeInstalled(data?.installed);
        if (map) installedMap = map;
        jobSeq += 1;
        applyJob(data?.job);
      }, (error) => {
        polling = false;
        if (destroyed || job.state !== 'running' || error?.name === 'AbortError') return;
        if (seq !== jobSeq) {
          schedulePoll();
          return;
        }
        pollFailures += 1;
        if (pollFailures >= MODEL3D_PACKS_POLL_FAILURES_MAX) {
          pollFailures = 0;
          canceling = false;
          job = IDLE_JOB;
          setNote(T.lost, true);
          return;
        }
        schedulePoll();
      })
      .finally(() => {
        if (controller) pending.delete(controller);
        render();
      });
  }

  /** `next` (a job from the server) becomes the job: a running one is
   *  polled, and the end of one seen running is reported once. */
  function applyJob(next) {
    job = normalizePackJob(next);
    if (job.state === 'running') {
      watching = true;
      schedulePoll();
      return;
    }
    stopPolling();
    canceling = false;
    if (!watching) return;
    watching = false;
    finishJob(job);
  }
  function finishJob(ended) {
    const title = ended.title || titleOf(ended.packId);
    if (ended.state === 'done') {
      setNote(T.done(title));
      notify({ action: 'installed', packId: ended.packId, folder: folderOf(ended.packId),
        ...(T.sharedJob && ended.jobId ? { jobId: ended.jobId } : {}) });
      loadCatalog();
    } else if (ended.state === 'cancelled') {
      setNote(T.canceled);
    } else if (ended.state === 'error') {
      setNote(ended.error || T.jobFailed, true);
    }
  }

  /* ---- Requests ---- */
  function loadCatalog({ refresh = false } = {}) {
    if (destroyed) return Promise.resolve(false);
    catalogAbort?.abort();
    const controller = makeAbort();
    catalogAbort = controller;
    const token = ++catalogToken;
    const seq = jobSeq;
    loading = true;
    loadError = '';
    render();
    return Promise.resolve()
      .then(() => request(`${base}/catalog${refresh ? '?refresh=1' : ''}`, { signal: controller?.signal }))
      .then((data) => {
        if (destroyed || token !== catalogToken) return false;
        packs = (Array.isArray(data?.packs) ? data.packs : []).map(normalizePack).filter(Boolean);
        offline = data?.offline === true || Boolean(text(data?.catalogError));
        // A status answer that came in meanwhile is newer than this one's job.
        if (seq === jobSeq) {
          const map = normalizeInstalled(data?.installed);
          if (map) installedMap = map;
          applyJob(data?.job);
        }
        return true;
      }, (error) => {
        if (destroyed || token !== catalogToken || error?.name === 'AbortError') return false;
        loadError = T.failed;
        return false;
      })
      .finally(() => {
        if (token !== catalogToken) return;
        catalogAbort = null;
        loading = false;
        render();
      });
  }

  function post(path, body) {
    const controller = makeAbort();
    if (controller) pending.add(controller);
    return Promise.resolve()
      .then(() => request(`${base}${path}`, { method: 'POST', body, signal: controller?.signal }))
      .finally(() => { if (controller) pending.delete(controller); });
  }
  const failed = (error, fallback) => {
    if (destroyed || error?.name === 'AbortError') return;
    setNote(text(error?.message) || fallback, true);
  };

  /** Downloads pack `id` (Download or Update). */
  function install(id) {
    if (destroyed || !id || job.state === 'running' || busy) return Promise.resolve(false);
    busy = id;
    setNote('');
    render();
    return post('/install', { id })
      .then((data) => {
        busy = '';
        if (destroyed) return false;
        jobSeq += 1;
        watching = true;
        applyJob(data?.job);
        return true;
      }, (error) => {
        busy = '';
        failed(error, T.startFailed);
        return false;
      })
      .finally(render);
  }
  function cancel() {
    if (destroyed || job.state !== 'running' || canceling) return Promise.resolve(false);
    canceling = true;
    render();
    return post('/cancel', {})
      .then((data) => {
        if (destroyed) return false;
        jobSeq += 1;
        applyJob(data?.job);
        return true;
      }, (error) => {
        canceling = false;
        failed(error, T.cancelFailed);
        return false;
      })
      .finally(render);
  }
  function removePack(id) {
    if (destroyed || !id || job.state === 'running' || busy) return Promise.resolve(false);
    const title = titleOf(id);
    const folder = folderOf(id);
    busy = id;
    setNote('');
    render();
    return post('/remove', { id })
      .then((data) => {
        busy = '';
        if (destroyed) return false;
        const map = normalizeInstalled(data?.installed);
        if (map) installedMap = map;
        const removed = Array.isArray(data?.removed)
          ? data.removed.length > 0
          : (typeof data?.removed === 'string' ? data.removed.trim().length > 0 : data?.removed === true);
        if (removed) {
          setNote(T.removed(title));
          notify({ action: 'removed', packId: id, folder });
        } else setNote(T.notRemoved(title));
        loadCatalog();
        return removed;
      }, (error) => {
        busy = '';
        failed(error, T.removeFailed);
        return false;
      })
      .finally(render);
  }

  /* ---- Showing ---- */
  /** The cards: the catalog's packs, then installed packs it no longer lists
   *  (or every installed pack while GitHub cannot be reached). */
  function entries() {
    const out = [];
    const seen = new Set();
    for (const pack of packs || []) {
      seen.add(pack.id);
      const mine = installedMap ? installedMap[pack.id] || null : (pack.installed ? { version: pack.installedVersion } : null);
      const mineVersion = text(mine?.version);
      const update = Boolean(mine) && pack.updateAvailable && !(mineVersion && pack.version && mineVersion === pack.version);
      out.push({
        id: pack.id, title: pack.title, description: pack.description, preview: pack.preview, count: pack.count, bytes: pack.bytes, installed: Boolean(mine), update, listed: true,
        folderInUse: !mine && pack.folderInUse,
      });
    }
    for (const [id, mine] of Object.entries(installedMap || {})) {
      if (seen.has(id)) continue;
      const count = Number(mine.count);
      out.push({
        id,
        title: text(mine.title) || id,
        description: text(mine.description),
        count: Number.isInteger(count) && count >= 0 ? count : null,
        bytes: finite(mine.bytes),
        installed: true,
        update: false,
        listed: false,
      });
    }
    return out;
  }
  function actButton(act, entry, label, title, disabled) {
    const node = el('button', `viz-btn viz-clip-go viz-3d-pack-${act}`, {
      type: 'button', 'data-pack-act': act, 'data-pack-id': entry.id, title,
    }, label);
    node.disabled = disabled;
    return node;
  }
  function card(entry, blocked) {
    const item = el('div', 'viz-3d-pack-card', { role: 'listitem', 'data-pack-id': entry.id });
    const top = el('div', 'viz-3d-pack-head');
    top.append(el('span', 'viz-3d-pack-title', { title: entry.title }, entry.title));
    if (entry.installed) {
      top.append(el('span', `viz-clip-tag viz-3d-pack-badge${entry.update ? ' viz-3d-pack-badge-update' : ''}`, {}, entry.update ? T.updateBadge : T.installed));
    }
    item.append(top);
    const meta = packMetaText(entry.count, entry.bytes, T.countLabel);
    if (meta) item.append(el('p', 'viz-3d-pack-meta', {}, meta));
    if (entry.description) item.append(el('p', 'viz-3d-pack-desc', { title: entry.description }, shortText(entry.description)));
    if (T.preview && entry.preview?.length) {
      item.append(el('p', 'viz-3d-pack-meta', {}, T.preview(entry.preview)));
    }
    const folderConflict = entry.folderInUse && T.folderInUse;
    if (folderConflict) item.append(el('p', 'viz-3d-packs-error', {}, folderConflict));
    const actions = el('div', 'viz-3d-pack-actions');
    if (!entry.installed) actions.append(actButton('install', entry, T.download, T.downloadTitle(entry.title), blocked || Boolean(folderConflict)));
    else {
      if (entry.update && entry.listed) actions.append(actButton('install', entry, T.update, T.updateTitle(entry.title), blocked));
      actions.append(actButton('remove', entry, T.remove, T.removeTitle(entry.title), blocked));
    }
    item.append(actions);
    return item;
  }
  function jobLine() {
    const title = job.title || titleOf(job.packId);
    if (job.phase === 'verifying') return T.verifying(title);
    if (job.phase === 'extracting') return T.extracting(title);
    if (job.phase === 'downloading') {
      return T.downloading(title, formatPackMb(job.downloaded), job.total > 0 ? formatPackMb(job.total) : '', jobPercent(job));
    }
    return T.preparing(title);
  }
  function setText(node, value) {
    node.hidden = !value;
    if (node.textContent !== value) node.textContent = value;
  }
  function render() {
    if (destroyed) return;
    button.setAttribute('aria-expanded', opened ? 'true' : 'false');
    drawer.hidden = !opened;
    refreshButton.disabled = loading;
    const items = entries();
    let state = '';
    let stateError = false;
    if (loading) state = T.loading;
    else if (loadError) {
      state = loadError;
      stateError = true;
    } else if (offline) {
      state = T.offline;
      stateError = true;
    } else if (packs && !items.length) state = T.empty;
    setText(status, state);
    status.className = `viz-mood viz-3d-packs-status${stateError ? ' viz-3d-packs-error' : ''}`;
    setText(message, note.text);
    message.className = `viz-mood viz-3d-packs-status viz-3d-packs-message${note.error ? ' viz-3d-packs-error' : ''}`;
    const running = job.state === 'running';
    jobBox.hidden = !running;
    if (running) {
      const pct = jobPercent(job);
      const line = jobLine();
      if (jobText.textContent !== line) jobText.textContent = line;
      const width = `${job.phase === 'downloading' ? pct : 100}%`;
      if (fill.style.width !== width) fill.style.width = width;
      progress.setAttribute('aria-valuenow', String(job.phase === 'downloading' ? pct : 100));
      cancelButton.disabled = canceling;
    }
    const blocked = running || Boolean(busy);
    const key = JSON.stringify([blocked, items]);
    if (key !== shownKey) {
      shownKey = key;
      list.replaceChildren(...items.map((entry) => card(entry, blocked)));
    }
    list.hidden = items.length === 0;
  }

  /* ---- Opening and closing ---- */
  function open() {
    if (destroyed) return Promise.resolve(false);
    opened = true;
    render();
    if (loading) return Promise.resolve(false);
    return loadCatalog();
  }
  function close() {
    if (destroyed) return;
    opened = false;
    if (catalogAbort) {
      catalogAbort.abort();
      catalogAbort = null;
      catalogToken += 1;
      loading = false;
    }
    render();
  }
  function refresh() {
    if (destroyed || !opened) return Promise.resolve(false);
    setNote('');
    return loadCatalog({ refresh: true });
  }

  bind(button, 'click', () => {
    if (opened) close();
    else open();
  });
  bind(refreshButton, 'click', () => { refresh(); });
  bind(closeButton, 'click', () => {
    close();
    try { button.focus?.(); } catch (_) {}
  });
  bind(cancelButton, 'click', () => { cancel(); });
  // The cards are rebuilt as packs change: one listener on their list.
  bind(list, 'click', (event) => {
    const node = actOf(event);
    if (!node || node.disabled) return;
    const id = node.getAttribute('data-pack-id');
    const act = node.getAttribute('data-pack-act');
    if (act === 'install') install(id);
    else if (act === 'remove') removePack(id);
  });

  return {
    button,
    drawer,
    list,
    status,
    message,
    progress,
    fill,
    jobText,
    cancelButton,
    refreshButton,
    closeButton,
    open,
    close,
    refresh,
    install,
    cancel,
    remove: removePack,
    isOpen: () => opened,
    // A second drawer (Settings) may have started a job for this library.
    get revision() { return jobSeq; },
    syncStatus(data, revision = jobSeq) {
      if (destroyed || revision !== jobSeq) return false;
      const map = normalizeInstalled(data?.installed);
      if (map || data?.job) jobSeq += 1;
      if (map) installedMap = map;
      if (data?.job) applyJob(data.job);
      render();
      return true;
    },
    get job() { return job; },
    get polling() { return pollTimer !== null || polling; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const stop of unlisten.splice(0)) stop();
      stopPolling();
      catalogAbort?.abort();
      catalogAbort = null;
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}
