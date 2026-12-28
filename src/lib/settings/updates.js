import { runSharedUpdateCheck } from '../update-status.js';

export const UPDATE_CHECK_FAILED = 'Could not check for updates right now. Try again later.';

function formatUpdateMegabytes(downloadedBytes, totalBytes) {
  const downloadedMb = (Number(downloadedBytes) || 0) / (1024 * 1024);
  const totalMb = (Number(totalBytes) || 0) / (1024 * 1024);
  if (totalMb > 0) return `${downloadedMb.toFixed(1)} / ${totalMb.toFixed(1)} MB`;
  return `${downloadedMb.toFixed(1)} MB`;
}

function isNewerReleaseVersion(candidate, baseline) {
  // Match worldmedia_updates.py, including zero padding and ignored release suffixes.
  function parts(value) {
    if (typeof value !== 'string') return null;
    const match = /^[vV]?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/.exec(value.trim());
    return match ? match[1].split('.').map(BigInt) : null;
  }
  const next = parts(candidate);
  const current = parts(baseline);
  if (!next || !current) return false;
  for (let i = 0; i < Math.max(next.length, current.length); i++) {
    const a = next[i] ?? 0n;
    const b = current[i] ?? 0n;
    if (a !== b) return a > b;
  }
  return false;
}

/** Check GitHub for a newer release and orchestrate optional 1-click staged self-updating. */
export function bindUpdateCheck({
  button,
  status,
  link,
  installButton = null,
  cancelButton = null,
  progress = null,
  check,
  initialCheck = null,
  onCheckResult = null,
  onCheckError = null,
  subscribeCheck = null,
  getStatus = null,
  startDownload = null,
  cancelDownload = null,
  flushProfile = null,
  applyUpdate = null,
  pollMs = 400,
  setTimer = (fn, ms) => (typeof window !== 'undefined' ? window.setTimeout(fn, ms) : setTimeout(fn, ms)),
  clearTimer = (id) => (typeof window !== 'undefined' ? window.clearTimeout(id) : clearTimeout(id)),
  isDisposed = () => false,
}, currentVersion) {
  if (!button || !status) {
    return {
      run: async () => {},
      refresh: async () => {},
      hydrate: () => {},
      download: async () => {},
      cancelDownload: async () => {},
      apply: async () => {},
      cancel: () => {},
      destroy: () => {},
    };
  }
  const label = button.textContent;
  let destroyed = false;
  let running = false;
  let busy = false;
  let applying = false;
  let controller = null;
  let pollTimer = null;
  let availableVersion = '';
  let statusVersion = '';
  let readyVersion = '';
  let canSelfUpdate = false;
  let awaitingStatus = Boolean(initialCheck && typeof getStatus === 'function');
  let refreshing = false;

  const isClosed = () => destroyed || isDisposed();

  function clearPoll() {
    if (pollTimer !== null) {
      clearTimer(pollTimer);
      pollTimer = null;
    }
  }

  function hideProgress() {
    if (!progress) return;
    progress.hidden = true;
  }

  function setProgressIndeterminate() {
    if (!progress) return;
    progress.hidden = false;
    progress.max = 1;
    progress.removeAttribute('value');
  }

  function setProgressValue(done, total) {
    if (!progress) return;
    const safeTotal = Number(total) || 0;
    if (safeTotal <= 0) {
      setProgressIndeterminate();
      return;
    }
    const safeDone = Math.max(0, Math.min(Number(done) || 0, safeTotal));
    progress.hidden = false;
    progress.max = safeTotal;
    progress.value = safeDone;
    progress.setAttribute('value', String(safeDone));
  }

  function showDownloadButton(version) {
    if (!installButton || !version) return;
    installButton.textContent = `Update to v${version}`;
    installButton.hidden = refreshing;
    installButton.disabled = awaitingStatus || refreshing;
  }

  function showReady() {
    const versionLabel = readyVersion === 'latest' ? 'The update' : `v${readyVersion}`;
    status.textContent = `${versionLabel} is verified and ready. Your favorites and data folder stay untouched.`;
    status.dataset.state = 'ok';
    if (!installButton) return;
    installButton.textContent = `Restart & install v${readyVersion}`;
    installButton.hidden = false;
    installButton.disabled = false;
  }

  function schedulePoll() {
    clearPoll();
    if (isClosed() || typeof getStatus !== 'function') return;
    pollTimer = setTimer(() => {
      pollTimer = null;
      void pollOnce();
    }, pollMs);
  }

  const downloadPhases = ['checking', 'downloading', 'verifying', 'extracting'];

  function applyStatus(state) {
    if (isClosed() || !state || typeof state !== 'object') return;
    const phase = String(state.phase || 'idle');
    if (state.version) statusVersion = String(state.version);
    const ver = statusVersion || availableVersion;
    readyVersion = '';

    if ((state.running && phase !== 'applying') || downloadPhases.includes(phase)) {
      busy = true;
      button.disabled = true;
      if (installButton) installButton.hidden = true;
      if (cancelButton) {
        cancelButton.hidden = false;
        cancelButton.disabled = false;
      }
      delete status.dataset.state;
      if (phase === 'downloading') {
        const prefix = ver ? `Downloading v${ver}` : 'Downloading update';
        status.textContent = `${prefix} (${formatUpdateMegabytes(state.downloaded_bytes, state.total_bytes)})...`;
        if (Number(state.total_bytes) > 0) {
          setProgressValue(state.downloaded_bytes, state.total_bytes);
        } else {
          setProgressIndeterminate();
        }
      } else if (phase === 'verifying') {
        status.textContent = ver && ver !== availableVersion
          ? `Verifying SHA-256 checksum for v${ver}...` : 'Verifying SHA-256 checksum...';
        setProgressIndeterminate();
      } else if (phase === 'extracting') {
        status.textContent = ver ? `Extracting v${ver}...` : 'Extracting update...';
        setProgressIndeterminate();
      } else {
        status.textContent = state.message || 'Checking release metadata...';
        setProgressIndeterminate();
      }
      schedulePoll();
      return;
    }

    busy = false;
    clearPoll();
    hideProgress();
    if (cancelButton) {
      cancelButton.hidden = true;
      cancelButton.disabled = false;
    }

    if (phase === 'ready' || (state.ready && !['applying', 'error', 'cancelled'].includes(phase))) {
      button.disabled = false;
      statusVersion = ver;
      readyVersion = ver || 'latest';
      showReady();
      return;
    }

    if (phase === 'applying') {
      applying = true;
      button.disabled = true;
      if (installButton) installButton.disabled = true;
      if (cancelButton) cancelButton.disabled = true;
      delete status.dataset.state;
      status.textContent = ver ? `Restarting to install v${ver}...` : 'Restarting to install update...';
      return;
    }

    if (phase === 'cancelled') {
      button.disabled = false;
      delete status.dataset.state;
      status.textContent = state.message || 'Update download cancelled.';
      if (canSelfUpdate) showDownloadButton(availableVersion || statusVersion);
      return;
    }

    if (phase === 'error') {
      button.disabled = false;
      status.textContent = state.error || state.message || 'Automatic update failed.';
      status.dataset.state = 'error';
      if (canSelfUpdate) showDownloadButton(availableVersion || statusVersion);
    }
  }

  async function pollOnce() {
    if (isClosed() || typeof getStatus !== 'function') return;
    try {
      const state = await getStatus();
      if (isClosed()) return;
      applyStatus(state);
    } catch (error) {
      if (isClosed()) return;
      busy = false;
      clearPoll();
      hideProgress();
      button.disabled = false;
      if (cancelButton) cancelButton.hidden = true;
      status.textContent = error?.message || 'Could not read update status.';
      status.dataset.state = 'error';
    }
  }

  async function refresh() {
    if (isClosed() || refreshing || typeof getStatus !== 'function') return;
    refreshing = true;
    if (installButton) installButton.hidden = true;
    let state;
    try {
      state = await getStatus();
    } catch (_) {
      // Initial status sync on Settings open is best-effort.
    } finally {
      refreshing = false;
      awaitingStatus = false;
    }
    if (isClosed()) return;
    if (state && (state.running || state.ready || downloadPhases.includes(state.phase)
      || ['ready', 'applying', 'error', 'cancelled'].includes(state.phase))) {
      applyStatus(state);
    } else if (!running && !busy && !applying) {
      if (state) {
        readyVersion = '';
        statusVersion = '';
      }
      if (readyVersion) showReady();
      else if (canSelfUpdate) showDownloadButton(availableVersion || statusVersion);
    }
  }

  async function download() {
    if (isClosed() || awaitingStatus || refreshing || running || busy || applying || typeof startDownload !== 'function') return;
    const version = availableVersion || statusVersion;
    readyVersion = '';
    statusVersion = '';
    busy = true;
    clearPoll();
    button.disabled = true;
    if (installButton) installButton.hidden = true;
    if (cancelButton) {
      cancelButton.hidden = false;
      cancelButton.disabled = false;
    }
    setProgressIndeterminate();
    delete status.dataset.state;
    status.textContent = version ? `Starting download for v${version}...` : 'Starting update download...';
    try {
      const state = await startDownload(version);
      if (isClosed()) return;
      applyStatus(state);
    } catch (error) {
      if (isClosed()) return;
      busy = false;
      clearPoll();
      hideProgress();
      button.disabled = false;
      if (cancelButton) cancelButton.hidden = true;
      status.textContent = error?.message || 'Could not start the update download.';
      status.dataset.state = 'error';
      if (canSelfUpdate) showDownloadButton(version);
    }
  }

  async function stopDownload() {
    if (isClosed() || !busy || applying || typeof cancelDownload !== 'function') return;
    clearPoll();
    if (cancelButton) cancelButton.disabled = true;
    status.textContent = 'Cancelling update...';
    try {
      const state = await cancelDownload();
      if (isClosed()) return;
      applyStatus(state || { running: false, phase: 'cancelled', message: 'Update download cancelled.' });
    } catch (error) {
      if (isClosed()) return;
      busy = false;
      hideProgress();
      button.disabled = false;
      if (cancelButton) cancelButton.hidden = true;
      status.textContent = error?.message || 'Could not cancel the update download.';
      status.dataset.state = 'error';
    }
  }

  async function apply() {
    if (isClosed() || applying || typeof applyUpdate !== 'function') return;
    applying = true;
    clearPoll();
    button.disabled = true;
    if (installButton) installButton.disabled = true;
    if (cancelButton) {
      cancelButton.hidden = true;
      cancelButton.disabled = true;
    }
    hideProgress();
    delete status.dataset.state;
    const ver = statusVersion || availableVersion;
    status.textContent = ver ? `Restarting to install v${ver}...` : 'Restarting to install update...';
    try {
      if (typeof flushProfile === 'function') {
        await Promise.resolve().then(() => flushProfile()).catch(() => {});
      }
      const state = await applyUpdate();
      if (isClosed()) return;
      readyVersion = '';
      if (state) applyStatus({ ...state, phase: 'applying' });
    } catch (error) {
      if (isClosed()) return;
      applying = false;
      button.disabled = false;
      if (installButton) installButton.disabled = false;
      status.textContent = error?.message || 'Could not install the update.';
      status.dataset.state = 'error';
    }
  }

  function cancel() {
    clearPoll();
    controller?.abort();
    controller = null;
  }

  function destroy() {
    destroyed = true;
    unsubscribeCheck?.();
    cancel();
  }

  function applyCheckResult(result) {
    if (link) link.hidden = true;
    const current = result?.current_version || currentVersion;
    const latest = typeof result?.latest_version === 'string' ? result.latest_version.trim() : '';
    availableVersion = result?.update_available ? latest : '';
    canSelfUpdate = Boolean(availableVersion) && result?.can_self_update === true;
    if (readyVersion && (!canSelfUpdate || !isNewerReleaseVersion(latest, readyVersion))) {
      showReady();
      return;
    }
    readyVersion = '';
    if (availableVersion) {
      const baseText = `Update available: v${latest} (you have v${current}).`;
      status.textContent = !canSelfUpdate && result.update_disabled_reason
        ? `${baseText} ${result.update_disabled_reason}`
        : baseText;
      status.dataset.state = 'ok';
      if (link) {
        const url = typeof result.release_url === 'string'
          && result.release_url.startsWith('https://github.com/aivrar/Open-Media-Explorer/releases/')
          ? result.release_url
          : 'https://github.com/aivrar/Open-Media-Explorer/releases/latest';
        link.href = url;
        link.hidden = false;
      }
      if (installButton) {
        if (canSelfUpdate) {
          showDownloadButton(latest);
        } else {
          installButton.hidden = true;
        }
      }
    } else if (latest) {
      status.textContent = `You are up to date (v${current}).`;
      status.dataset.state = 'ok';
      if (installButton) installButton.hidden = true;
    } else {
      if (installButton) installButton.hidden = true;
      status.textContent = UPDATE_CHECK_FAILED;
      status.dataset.state = 'error';
    }
  }

  function hydrate(result) {
    if (result && !isClosed() && !running && !busy && !applying && !readyVersion) {
      applyCheckResult(result);
    }
  }
  if (initialCheck) applyCheckResult(initialCheck);
  const unsubscribeCheck = subscribeCheck?.(entry => hydrate(entry?.result));

  async function run() {
    if (running || busy || applying || isClosed()) return;
    running = true;
    controller = new AbortController();
    const { signal } = controller;
    button.disabled = true;
    button.textContent = 'Checking...';
    if (!readyVersion) {
      status.textContent = 'Checking GitHub for the latest release...';
      delete status.dataset.state;
      if (installButton) installButton.hidden = true;
    }
    if (link) link.hidden = true;
    if (cancelButton) cancelButton.hidden = true;
    hideProgress();
    try {
      const result = await runSharedUpdateCheck({ check, signal });
      if (isClosed() || signal.aborted) return;
      if (!busy && !applying) applyCheckResult(result);
      if (result) onCheckResult?.(result);
      else onCheckError?.();
    } catch (error) {
      if (isClosed() || signal.aborted || error?.name === 'AbortError') return;
      if (!busy && !applying) applyCheckResult(null);
      onCheckError?.();
    } finally {
      running = false;
      controller = null;
      if (!isClosed()) {
        if (!busy && !applying) button.disabled = false;
        button.textContent = label;
      }
    }
  }

  button.addEventListener('click', () => { void run(); });
  installButton?.addEventListener('click', () => {
    if (readyVersion) {
      void apply();
    } else {
      void download();
    }
  });
  cancelButton?.addEventListener('click', () => { void stopDownload(); });
  return { run, refresh, hydrate, download, cancelDownload: stopDownload, apply, cancel, destroy };
}
