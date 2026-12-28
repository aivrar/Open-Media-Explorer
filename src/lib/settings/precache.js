import { cancelComputerPrecache, getComputerPrecacheStatus, startComputerPrecache } from '../computer-client.js';
import { cancelFfmpegInstall, getFfmpegStatus, startFfmpegInstall } from '../ffmpeg-client.js';
import { toolInstalling } from './mpv-section.js';

export const PRECACHE_CACHE_DISABLED_NOTE = 'Enable "Save caches on disk" above before preparing your library.';
export const PRECACHE_POLL_MS = 750;

export function formatPrecacheStatus(status) {
  if (!status || typeof status !== 'object') return '';
  const phase = status.phase || 'idle';
  if (phase === 'scanning') {
    const foldersDone = Math.max(0, Number(status.scan_folders_done || 0));
    const foldersTotal = Math.max(0, Number(status.scan_folders_total || 0));
    const itemsFound = Math.max(0, Number(status.scan_items_found || 0));
    const currentFolder = typeof status.scan_current_folder === 'string' ? status.scan_current_folder.trim() : '';
    const scanPhase = typeof status.scan_phase === 'string' ? status.scan_phase : '';
    const filesRead = Math.max(0, Number(status.scan_files_read || 0));
    const filesToRead = Math.max(0, Number(status.scan_files_to_read || 0));

    if (scanPhase === 'reading' && filesToRead > 0) {
      return foldersTotal > 1
        ? `Reading tags (${filesRead.toLocaleString('en-US')} / ${filesToRead.toLocaleString('en-US')} files across ${foldersTotal.toLocaleString('en-US')} folders)...`
        : `Reading tags (${filesRead.toLocaleString('en-US')} / ${filesToRead.toLocaleString('en-US')} files)...`;
    }

    const itemWord = itemsFound === 1 ? 'item' : 'items';
    if (foldersTotal > 1) {
      if (currentFolder && foldersDone < foldersTotal) {
        const activeIndex = foldersDone + 1;
        return itemsFound > 0
          ? `Scanning folder ${activeIndex.toLocaleString('en-US')} of ${foldersTotal.toLocaleString('en-US')} (${currentFolder}) - ${itemsFound.toLocaleString('en-US')} ${itemWord} found...`
          : `Scanning folder ${activeIndex.toLocaleString('en-US')} of ${foldersTotal.toLocaleString('en-US')} (${currentFolder})...`;
      }
      const doneClamped = Math.min(foldersDone, foldersTotal);
      return itemsFound > 0
        ? `Scanning local folders (${doneClamped.toLocaleString('en-US')} / ${foldersTotal.toLocaleString('en-US')} folders, ${itemsFound.toLocaleString('en-US')} ${itemWord})...`
        : `Scanning local folders (${doneClamped.toLocaleString('en-US')} / ${foldersTotal.toLocaleString('en-US')} folders)...`;
    }

    if (foldersTotal === 1) {
      if (currentFolder) {
        return itemsFound > 0
          ? `Scanning local folders (${currentFolder}, ${itemsFound.toLocaleString('en-US')} ${itemWord} found)...`
          : `Scanning local folders (${currentFolder})...`;
      }
      if (itemsFound > 0) {
        return `Scanning local folders (${itemsFound.toLocaleString('en-US')} ${itemWord} found)...`;
      }
    } else if (itemsFound > 0) {
      return `Scanning local folders (${itemsFound.toLocaleString('en-US')} ${itemWord} found)...`;
    }

    if (typeof status.message === 'string' && status.message.trim()) return status.message.trim();
    return 'Scanning local folders...';
  }
  if (phase === 'artwork') {
    const total = Number(status.art_total || 0);
    const done = Number(status.art_done || 0);
    return total > 0
      ? `Caching artwork (${done.toLocaleString('en-US')} / ${total.toLocaleString('en-US')})...`
      : 'Caching artwork...';
  }
  if (phase === 'waveforms') {
    const total = Number(status.waveforms_total || 0);
    const done = Number(status.waveforms_done || 0);
    return total > 0
      ? `Building waveforms (${done.toLocaleString('en-US')} / ${total.toLocaleString('en-US')})...`
      : 'Building waveforms...';
  }
  if (phase === 'done') {
    const totalItems = Number(status.art_total || 0) + Number(status.waveforms_total || 0);
    if ((totalItems === 0 || status.art_failed || status.waveforms_failed) && status.message) return status.message;
    const artCached = Number(status.art_cached || 0);
    const wfCached = Number(status.waveforms_cached || 0);
    const already = Number(status.art_skipped || 0) + Number(status.waveforms_skipped || 0);
    const thumbWord = artCached === 1 ? 'thumbnail' : 'thumbnails';
    const waveWord = wfCached === 1 ? 'waveform' : 'waveforms';
    let text = `Ready -- cached ${artCached.toLocaleString('en-US')} ${thumbWord} and ${wfCached.toLocaleString('en-US')} ${waveWord}`;
    if (already > 0) text += ` (${already.toLocaleString('en-US')} already cached)`;
    text += '.';
    if (typeof status.message === 'string' && /ffmpeg/i.test(status.message) && !status.message.startsWith('Ready --')) {
      text += ` ${status.message}`;
    } else if (typeof status.message === 'string' && status.message.includes('FFmpeg is not installed')) {
      return status.message;
    }
    return text;
  }
  if (phase === 'cancelled') {
    if (status.scan_completed && status.artwork_completed && status.waveforms_completed && status.mpv_ready !== false) {
      return 'Library preparation cancelled. Completed steps are saved.';
    }
    if (typeof status.message === 'string' && status.message.trim()) return status.message.trim();
    if (status.scan_completed || status.artwork_completed || status.waveforms_completed) {
      return 'Library preparation cancelled. Completed steps are saved -- click Resume to continue.';
    }
    return 'Library preparation cancelled.';
  }
  if (phase === 'idle') {
    if (status.scan_completed && (!status.artwork_completed || !status.waveforms_completed)) {
      return 'Completed steps are saved -- click Resume to continue.';
    }
    if (typeof status.message === 'string' && status.message.trim()) return status.message.trim();
    return '';
  }
  if (phase === 'error') return status.error || status.message || 'Library preparation failed.';
  return status.message || '';
}

function setHiddenAttr(el, hide) {
  if (!el) return;
  const isHidden = Boolean(hide);
  if (isHidden) {
    el.setAttribute?.('hidden', '');
  } else {
    el.removeAttribute?.('hidden');
  }
  el.hidden = isHidden;
}

/** Wire the one-touch Prepare library control (FFmpeg + MPV + scan + artwork + waveforms). */
export function bindLibraryPrecache({
  startButton,
  cancelButton,
  progress,
  statusEl,
  metaEl = null,
  ffmpegBadge = null,
  ffmpegCheckEl = null,
  ffmpegLabelEl = null,
  mpvBadge = null,
  mpvCheckEl = null,
  mpvLabelEl = null,
  onMpvChange = null,
  doneScanBadge = null,
  doneArtworkBadge = null,
  doneWaveformsBadge = null,
  scanCheckEl = null,
  artworkCheckEl = null,
  waveformsCheckEl = null,
  stepEl = null,
  isSaveCachesEnabled = () => true,
  getDestination = () => 'portable',
  getFfmpegStatus: fetchFfmpegStatus = getFfmpegStatus,
  startFfmpegInstall: beginFfmpegInstall = startFfmpegInstall,
  cancelFfmpegInstall: stopFfmpegInstall = cancelFfmpegInstall,
  getPrecacheStatus: fetchPrecacheStatus = getComputerPrecacheStatus,
  startPrecache: beginPrecache = startComputerPrecache,
  cancelPrecache: stopPrecache = cancelComputerPrecache,
  onFfmpegStatus = null,
  onFinished = null,
  pollMs = PRECACHE_POLL_MS,
  ffmpegPollMs = 750,
  setTimer = (fn, ms) => (typeof window !== 'undefined' ? window.setTimeout(fn, ms) : setTimeout(fn, ms)),
  clearTimer = (id) => (typeof window !== 'undefined' ? window.clearTimeout(id) : clearTimeout(id)),
  isDisposed = () => false,
} = {}) {
  if (!startButton || !statusEl) {
    return {
      start: async () => {},
      cancel: async () => {},
      refresh: async () => {},
      syncSaveCachesState: () => {},
      setFfmpegStatus: () => {},
      setMpvStatus: () => {},
      destroy: () => {},
    };
  }
  let destroyed = false;
  let busy = false;
  let checkingFfmpeg = false;
  let installingFfmpeg = false;
  let cancelRequested = false;
  let generation = 0;
  let launching = null;
  let toolState = null;
  let pollTimer = null;
  let waitTimer = null;
  let waitResolve = null;

  const checkEl = ffmpegCheckEl || ffmpegBadge?.querySelector?.('[data-precache-ffmpeg-check]') || null;
  const labelEl = ffmpegLabelEl || ffmpegBadge?.querySelector?.('[data-precache-ffmpeg-label]') || null;
  const scanDoneEl = doneScanBadge || metaEl?.querySelector?.('[data-precache-done-scan]') || null;
  const artworkDoneEl = doneArtworkBadge || metaEl?.querySelector?.('[data-precache-done-artwork]') || null;
  const waveformsDoneEl = doneWaveformsBadge || metaEl?.querySelector?.('[data-precache-done-waveforms]') || null;
  const scanCheck = scanCheckEl || scanDoneEl?.querySelector?.('[data-precache-scan-check]') || null;
  const artworkCheck = artworkCheckEl || artworkDoneEl?.querySelector?.('[data-precache-artwork-check]') || null;
  const waveformsCheck = waveformsCheckEl || waveformsDoneEl?.querySelector?.('[data-precache-waveforms-check]') || null;
  const idleStartLabel = startButton.textContent || 'Prepare library';
  let lastPrecacheStatus = null;
  let mpvState;
  let mpvStatusLive = false;

  const isClosed = () => destroyed || isDisposed();

  function syncMetaVisibility() {
    if (!metaEl) return;
    setHiddenAttr(metaEl, false);
  }

  function noSavedFolders(status) {
    if (!status || typeof status !== 'object') return false;
    const artTotal = Number(status.art_total || 0);
    const wfTotal = Number(status.waveforms_total || 0);
    const scanFoldersTotal = Number(status.scan_folders_total || 0);
    const message = typeof status.message === 'string' ? status.message : '';
    return artTotal === 0 && wfTotal === 0 && scanFoldersTotal === 0
      && /no saved local folders/i.test(message);
  }

  function computeCompletedSteps(status) {
    if (!status || typeof status !== 'object') {
      return { scan: false, artwork: false, waveforms: false };
    }
    if (noSavedFolders(status)) {
      return { scan: false, artwork: false, waveforms: false };
    }
    const phase = status.phase || 'idle';
    const hasExplicit = ['scan_completed', 'artwork_completed', 'waveforms_completed']
      .some((key) => typeof status[key] === 'boolean');
    if (hasExplicit) {
      return {
        scan: Boolean(status.scan_completed),
        artwork: Boolean(status.artwork_completed),
        waveforms: Boolean(status.waveforms_completed),
      };
    }
    if (phase === 'artwork') {
      return { scan: true, artwork: false, waveforms: false };
    }
    if (phase === 'waveforms') {
      return { scan: true, artwork: true, waveforms: false };
    }
    if (phase === 'done') {
      const wfTotal = Number(status.waveforms_total || 0);
      const message = typeof status.message === 'string' ? status.message : '';
      const waveformsSkippedNoFfmpeg = /skipped uncached audio waveforms/i.test(message)
        || (wfTotal > 0 && status.ffmpeg_ready === false);
      return {
        scan: true,
        artwork: true,
        waveforms: !waveformsSkippedNoFfmpeg,
      };
    }
    return { scan: false, artwork: false, waveforms: false };
  }

  function pillState(completed, active) {
    if (active) return 'active';
    if (completed) return 'ready';
    return 'pending';
  }

  function renderStepBadge(el, check, completed, active) {
    if (!el) return;
    const state = pillState(completed, active);
    el.dataset.state = state;
    setHiddenAttr(el, false);
    if (check) setHiddenAttr(check, state !== 'ready');
  }

  function renderCompletedSteps(status) {
    if (isClosed()) return;
    if (status && typeof status === 'object') {
      if (!installingFfmpeg && typeof status.ffmpeg_ready === 'boolean' && !toolState) {
        if (status.ffmpeg_ready) setFfmpegStatus({ state: 'ready' });
        else renderFfmpegBadge('missing');
      }
      const previous = lastPrecacheStatus;
      lastPrecacheStatus = status;
      if (typeof status.mpv_ready === 'boolean') {
        const installing = status.running && status.phase === 'mpv';
        // Job snapshots can predate the installer's final probe. Only a
        // live tool status (including Remove) can clear a confirmed ready.
        if (status.mpv_ready) {
          if (!mpvStatusLive) setMpvStatus({ state: 'ready' }, false);
        } else if (mpvState !== 'ready') {
          if (installing) setMpvStatus({ state: 'installing', progress: status.mpv_progress,
            cancel_requested: cancelRequested }, false);
          else if (previous?.phase === 'mpv' && status.phase === 'cancelled') setMpvStatus({ state: 'cancelled' }, false);
          else if (status.mpv_error && mpvState !== 'cancelled') setMpvStatus({ state: 'error' }, false);
          else if (!mpvState) setMpvStatus({ state: 'missing' }, false);
        }
        if ((previous?.phase !== status.phase && (installing || previous?.phase === 'mpv'))
            || (previous?.mpv_ready === false && status.mpv_ready)) onMpvChange?.();
      }
    }
    const src = status && typeof status === 'object' ? status : lastPrecacheStatus;
    const completed = computeCompletedSteps(src);
    const phase = src && typeof src === 'object' ? (src.phase || '') : '';
    renderStepBadge(scanDoneEl, scanCheck, completed.scan, phase === 'scanning');
    renderStepBadge(artworkDoneEl, artworkCheck, completed.artwork, phase === 'artwork');
    renderStepBadge(waveformsDoneEl, waveformsCheck, completed.waveforms, phase === 'waveforms');
    syncMetaVisibility();
    syncStartLabel(src);
  }

  function syncStartLabel(status) {
    if (isClosed() || !startButton) return;
    const completed = computeCompletedSteps(status);
    const running = Boolean(status && status.running);
    if (!running && completed.scan && (!completed.artwork || !completed.waveforms || (mpvState && mpvState !== 'ready'))) {
      startButton.textContent = 'Resume';
    } else {
      startButton.textContent = idleStartLabel;
    }
  }

  function setMpvStatus(status, live = true) {
    if (isClosed() || !status) return;
    if (live) mpvStatusLive = true;
    mpvState = status.state;
    renderToolBadge('MPV', mpvBadge, mpvCheckEl, mpvLabelEl,
      mpvState === 'installing' && status.cancel_requested ? 'cancelling' : mpvState, status.progress);
    syncStartLabel(lastPrecacheStatus);
  }

  function renderFfmpegBadge(state, progressRatio) {
    renderToolBadge('FFmpeg', ffmpegBadge, checkEl, labelEl, state, progressRatio);
  }

  function renderToolBadge(name, badge, check, label, state, progressRatio = 0) {
    if (isClosed() || !badge) return;
    let badgeState = 'pending';
    let text = name;
    let showCheck = false;
    if (state === 'ready') {
      badgeState = 'ready';
      text = name;
      showCheck = true;
    } else if (state === 'installing') {
      const pct = Math.round((Number(progressRatio) || 0) * 100);
      badgeState = 'active';
      text = pct > 0 ? `Installing ${name} (${pct}%)...` : `Installing ${name}...`;
    } else if (state === 'cancelling') {
      badgeState = 'active';
      text = 'Cancelling ' + name + ' installation...';
    } else if (state === 'checking') {
      badgeState = 'active';
      text = `Checking ${name}...`;
    } else if (state === 'cancelled') {
      text = name + ' installation cancelled';
    } else if (state === 'error') {
      badgeState = 'error';
      text = `${name} install failed`;
    }
    badge.dataset.state = badgeState;
    setHiddenAttr(badge, false);
    setHiddenAttr(check, !showCheck);
    if (label) {
      label.textContent = text;
    } else {
      badge.textContent = text;
    }
    syncMetaVisibility();
  }

  function setFfmpegStatus(ffStatus) {
    if (isClosed() || !ffStatus || typeof ffStatus !== 'object') return;
    toolState = ffStatus.state;
    renderFfmpegBadge(ffStatus.state === 'installing' && ffStatus.cancel_requested ? 'cancelling'
      : ffStatus.state || 'missing', ffStatus.progress);
  }

  function clearPoll() {
    if (pollTimer !== null) {
      clearTimer(pollTimer);
      pollTimer = null;
    }
  }

  function clearWait() {
    if (waitTimer !== null) {
      clearTimer(waitTimer);
      waitTimer = null;
    }
    if (waitResolve) {
      const done = waitResolve;
      waitResolve = null;
      done();
    }
  }

  function delay(ms) {
    return new Promise((resolve) => {
      waitResolve = resolve;
      waitTimer = setTimer(() => {
        waitTimer = null;
        waitResolve = null;
        resolve();
      }, ms);
    });
  }

  function setProgressIndeterminate() {
    if (!progress) return;
    progress.hidden = false;
    progress.max = 1;
    progress.removeAttribute('value');
  }

  function setProgressValue(done, total) {
    if (!progress) return;
    progress.hidden = false;
    const safeTotal = Math.max(1, Number(total) || 1);
    const safeDone = Math.max(0, Math.min(Number(done) || 0, safeTotal));
    progress.max = safeTotal;
    progress.value = safeDone;
    progress.setAttribute('value', String(safeDone));
  }

  function hideProgress() {
    if (!progress) return;
    progress.hidden = true;
  }

  function syncSaveCachesState() {
    if (isClosed() || busy) return;
    const enabled = Boolean(isSaveCachesEnabled());
    startButton.disabled = !enabled;
    if (!enabled) {
      statusEl.textContent = PRECACHE_CACHE_DISABLED_NOTE;
      delete statusEl.dataset.state;
    } else if (statusEl.textContent === PRECACHE_CACHE_DISABLED_NOTE) {
      statusEl.textContent = '';
      delete statusEl.dataset.state;
    }
  }

  function setRunningUi(running) {
    if (isClosed()) return;
    if (running) {
      startButton.disabled = true;
      if (cancelButton) {
        cancelButton.hidden = false;
        cancelButton.disabled = cancelRequested;
      }
    } else {
      cancelRequested = false;
      startButton.disabled = !isSaveCachesEnabled();
      if (cancelButton) {
        cancelButton.hidden = true;
        cancelButton.disabled = false;
      }
      hideProgress();
    }
  }

  function applyPrecacheStatus(status) {
    if (isClosed() || !status) return;
    const running = Boolean(status.running);
    busy = running;
    renderCompletedSteps(status);
    statusEl.textContent = formatPrecacheStatus(mpvState === 'ready' ? { ...status, mpv_ready: true } : status);
    if (status.phase === 'error') {
      statusEl.dataset.state = 'error';
    } else {
      delete statusEl.dataset.state;
    }
    if (running) {
      setRunningUi(true);
      if (status.phase === 'mpv' && status.mpv_progress > 0) {
        setProgressValue(Math.round(status.mpv_progress * 100), 100);
      } else if (status.phase === 'scanning') {
        if (status.scan_phase === 'reading' && Number(status.scan_files_to_read) > 0) {
          setProgressValue(status.scan_files_read, status.scan_files_to_read);
        } else if (Number(status.scan_folders_total) > 0 && Number(status.scan_folders_done) > 0) {
          setProgressValue(status.scan_folders_done, status.scan_folders_total);
        } else if (Number(status.total) > 0 && Number(status.done) > 0) {
          setProgressValue(status.done, status.total);
        } else {
          setProgressIndeterminate();
        }
      } else if (status.phase === 'artwork' || status.phase === 'waveforms') {
        if (Number(status.total) > 0) {
          setProgressValue(status.done, status.total);
        } else {
          setProgressIndeterminate();
        }
      } else {
        setProgressIndeterminate();
      }
      schedulePoll();
    } else {
      clearPoll();
      setRunningUi(false);
      if (!isSaveCachesEnabled() && status.phase === 'idle') {
        syncSaveCachesState();
      }
      if (status.phase === 'done' || status.phase === 'cancelled' || status.phase === 'error') {
        onFinished?.(status);
      }
    }
  }

  function schedulePoll() {
    clearPoll();
    if (isClosed()) return;
    pollTimer = setTimer(() => {
      pollTimer = null;
      void pollOnce();
    }, pollMs);
  }

  async function pollOnce() {
    if (isClosed()) return;
    const run = generation;
    try {
      const status = await fetchPrecacheStatus();
      if (isClosed() || run !== generation) return;
      applyPrecacheStatus(status);
    } catch (error) {
      if (isClosed() || run !== generation) return;
      busy = false;
      clearPoll();
      renderCompletedSteps(null);
      setRunningUi(false);
      statusEl.textContent = error?.message || 'Could not read library preparation status.';
      statusEl.dataset.state = 'error';
    }
  }

  async function refresh() {
    if (isClosed()) return;
    syncSaveCachesState();
    if (busy) return;
    const run = ++generation;
    try {
      const status = await fetchPrecacheStatus();
      if (isClosed() || run !== generation || !status) return;
      if (status.running) {
        applyPrecacheStatus(status);
      } else {
        renderCompletedSteps(status);
        statusEl.textContent = formatPrecacheStatus(mpvState === 'ready' ? { ...status, mpv_ready: true } : status);
        if (status.phase === 'error') {
          statusEl.dataset.state = 'error';
        } else {
          delete statusEl.dataset.state;
        }
        syncSaveCachesState();
      }
    } catch (_) {
      // Initial status check is best-effort while opening Settings.
    }
  }

  async function start() {
    if (busy || isClosed()) return;
    if (!isSaveCachesEnabled()) {
      startButton.disabled = true;
      statusEl.textContent = PRECACHE_CACHE_DISABLED_NOTE;
      statusEl.dataset.state = 'error';
      return;
    }
    const run = ++generation;
    const stale = () => isClosed() || run !== generation;
    busy = true;
    cancelRequested = false;
    installingFfmpeg = false;
    clearPoll();
    setRunningUi(true);
    setProgressIndeterminate();
    delete statusEl.dataset.state;
    renderCompletedSteps(null);
    if (toolState !== 'ready') renderFfmpegBadge('checking');
    statusEl.textContent = 'Checking FFmpeg...';

    try {
      checkingFfmpeg = true;
      let ffStatus = await fetchFfmpegStatus();
      if (stale()) return;
      checkingFfmpeg = false;
      if (ffStatus) {
        setFfmpegStatus(ffStatus);
        onFfmpegStatus?.(ffStatus);
      }
      if (cancelRequested) {
        busy = false;
        setRunningUi(false);
        statusEl.textContent = 'Library preparation cancelled.';
        return;
      }

      if (ffStatus?.state !== 'ready') {
        installingFfmpeg = true;
        if (ffStatus?.state !== 'installing') {
          statusEl.textContent = 'Installing FFmpeg...';
          renderFfmpegBadge('installing', 0);
          launching = beginFfmpegInstall(getDestination()).catch(error => {
            if (error?.code === 'INSTALL_ACTIVE') return fetchFfmpegStatus();
            throw error;
          });
          ffStatus = await launching;
          launching = null;
          if (stale()) return;
          if (ffStatus) {
            setFfmpegStatus(ffStatus);
            onFfmpegStatus?.(ffStatus);
          }
        }
        while (!isClosed() && !cancelRequested && ffStatus?.state === 'installing') {
          const pct = Math.round((Number(ffStatus.progress) || 0) * 100);
          setFfmpegStatus(ffStatus);
          if (pct > 0) {
            setProgressValue(pct, 100);
            statusEl.textContent = `Installing FFmpeg (${pct}%)...`;
          } else {
            setProgressIndeterminate();
            statusEl.textContent = 'Installing FFmpeg...';
          }
          await delay(ffmpegPollMs);
          if (isClosed() || cancelRequested) break;
          ffStatus = await fetchFfmpegStatus();
          if (stale()) return;
          if (ffStatus) {
            setFfmpegStatus(ffStatus);
            onFfmpegStatus?.(ffStatus);
          }
        }
        if (stale()) return;
        installingFfmpeg = false;
        if (cancelRequested || ffStatus?.state === 'cancelled') {
          busy = false;
          setRunningUi(false);
          statusEl.textContent = 'Library preparation cancelled.';
          return;
        }
        if (ffStatus?.state !== 'ready') {
          busy = false;
          setRunningUi(false);
          setFfmpegStatus({ state: 'error' });
          statusEl.textContent = ffStatus?.error?.message
            || ffStatus?.actionable_reason
            || 'FFmpeg installation failed.';
          statusEl.dataset.state = 'error';
          return;
        }
      }

      if (cancelRequested) {
        busy = false;
        setRunningUi(false);
        statusEl.textContent = 'Library preparation cancelled.';
        return;
      }

      setProgressIndeterminate();
      statusEl.textContent = 'Preparing library...';
      launching = beginPrecache();
      const precacheStatus = await launching;
      launching = null;
      if (stale()) return;
      applyPrecacheStatus(precacheStatus);
    } catch (error) {
      if (stale()) return;
      launching = null;
      if ((checkingFfmpeg || installingFfmpeg) && toolState !== 'ready') setFfmpegStatus({ state: 'error' });
      checkingFfmpeg = false;
      installingFfmpeg = false;
      busy = false;
      clearPoll();
      renderCompletedSteps(null);
      setRunningUi(false);
      statusEl.textContent = error?.message || 'Library preparation could not start.';
      statusEl.dataset.state = 'error';
    }
  }

  async function cancel() {
    if (!busy || isClosed() || cancelRequested) return;
    const run = ++generation;
    cancelRequested = true;
    clearPoll();
    clearWait();
    if (cancelButton) cancelButton.disabled = true;
    statusEl.textContent = 'Cancelling...';
    try {
      if (checkingFfmpeg) {
        checkingFfmpeg = false;
        busy = false;
        renderFfmpegBadge(toolState || 'pending');
        setRunningUi(false);
        statusEl.textContent = 'Library preparation cancelled.';
        return;
      }
      const stoppingFfmpeg = installingFfmpeg;
      const launched = launching ? await launching : null;
      const stale = () => isClosed() || run !== generation;
      if (run !== generation) return;
      if (stoppingFfmpeg) {
        let ffStatus = launched;
        if (ffStatus?.state !== 'ready' || toolInstalling(ffStatus)) {
          try {
            ffStatus = await stopFfmpegInstall();
          } catch (error) {
            if (error?.code !== 'NO_ACTIVE_INSTALL') throw error;
            ffStatus = null;
          }
        }
        if (stale()) return;
        if (!ffStatus || (toolInstalling(ffStatus) && !ffStatus.cancel_requested)) {
          ffStatus = await fetchFfmpegStatus();
        }
        while (!stale() && ffStatus) {
          setFfmpegStatus(ffStatus);
          onFfmpegStatus?.(ffStatus);
          if (!toolInstalling(ffStatus)) break;
          await delay(ffmpegPollMs);
          if (stale()) return;
          ffStatus = await fetchFfmpegStatus();
        }
        if (!ffStatus && !stale()) throw new Error('Could not read FFmpeg installation status.');
        if (stale()) return;
        busy = false;
        renderCompletedSteps(null);
        setRunningUi(false);
        statusEl.textContent = 'Library preparation cancelled.';
        return;
      }
      const status = await stopPrecache();
      if (stale()) return;
      if (status?.running) {
        schedulePoll();
      } else {
        applyPrecacheStatus(status || { running: false, phase: 'cancelled', message: 'Library preparation cancelled.' });
      }
      const ffmpeg = await Promise.allSettled([fetchFfmpegStatus(), onMpvChange?.()]);
      if (!stale() && ffmpeg[0].status === 'fulfilled' && ffmpeg[0].value) {
        setFfmpegStatus(ffmpeg[0].value);
        onFfmpegStatus?.(ffmpeg[0].value);
      }
    } catch (error) {
      if (isClosed() || run !== generation) return;
      busy = false;
      renderCompletedSteps(null);
      setRunningUi(false);
      statusEl.textContent = error?.message || 'Could not cancel library preparation.';
      statusEl.dataset.state = 'error';
    } finally {
      if (run === generation) {
        launching = null;
        installingFfmpeg = false;
      }
    }
  }

  function destroy() {
    destroyed = true;
    startButton.removeEventListener?.('click', startClick);
    cancelButton?.removeEventListener?.('click', cancelClick);
    clearPoll();
    clearWait();
  }

  setHiddenAttr(stepEl, true);
  renderCompletedSteps(null);
  function startClick() { void start(); }
  function cancelClick() { void cancel(); }
  startButton.addEventListener('click', startClick);
  cancelButton?.addEventListener('click', cancelClick);
  return { start, cancel, refresh, syncSaveCachesState, setFfmpegStatus, setMpvStatus, destroy };
}
