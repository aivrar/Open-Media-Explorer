import { getState, emit, saveSettings } from '../state.js';
import {
  cancelMpvInstall, getCachedMpvStatus, refreshMpvStatus, startMpvInstall, uninstallMpv,
} from '../mpv-client.js';

export const MPV_LOCAL_VIDEO_HINT = 'Plays local videos natively with hardware decoding and instant scrubbing (MKV, HEVC, AV1, ASS/PGS subtitles). Falls back to built-in playback when off or not installed.';
export const MPV_DESKTOP_NOTE = 'Embedded MPV activates in the Windows desktop app.';

export function mpvSettingsSectionHtml() {
  return `
        <section data-mpv-section>
          <h3>MPV video engine (optional add-on)</h3>
          <div class="tool-card">
            <div class="tool-card-head">
              <div>
                <label>MPV video engine</label>
                <span class="description" data-mpv-summary>Checking for MPV...</span>
              </div>
              <span class="tool-status" data-mpv-state role="status" aria-live="polite">Checking</span>
            </div>
            <div class="tool-detail" data-mpv-detail></div>
            <div class="tool-progress" data-mpv-progress role="progressbar" aria-label="MPV download progress" hidden>
              <span data-mpv-progress-bar></span>
            </div>
            <p class="tool-disclosure">
              Install downloads the official Windows x86_64 mpv build
              (shinchiro/mpv-winbuild-cmake) into the selected destination.
              Remove only deletes a copy this app installed.
            </p>
            <div class="tool-actions">
              <select data-mpv-destination aria-label="MPV installation destination">
                <option value="portable">Portable - next to this app</option>
                <option value="user">User folder</option>
              </select>
              <button class="btn btn-primary" type="button" data-act="mpv-install">Install MPV</button>
              <button class="btn" type="button" data-act="mpv-cancel" aria-label="Cancel MPV installation" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="mpv-remove" aria-label="Remove managed MPV">Remove</button>
            </div>
            <span class="description" data-mpv-note hidden>${MPV_DESKTOP_NOTE}</span>
          </div>
          <div class="row">
            <div>
              <label for="settings-use-mpv">Use MPV for local videos</label>
              <span class="description">${MPV_LOCAL_VIDEO_HINT}</span>
            </div>
            <input id="settings-use-mpv" type="checkbox" class="switch" data-field="useMpvForLocalVideo" />
          </div>
        </section>`;
}

export function toolInstalling(status) {
  return status?.installing === true || status?.state === 'installing';
}

export function renderInstallProgress(progress, bar, installing, percent) {
  if (progress) {
    progress.hidden = !installing;
    progress.setAttribute('aria-valuenow', String(percent));
  }
  if (bar) bar.style.width = percent + '%';
}

// The same guard applies to a direct click, a poll and the end of a mutation.
export function bindToolInstall(name, button, destination, getStatus, install, options) {
  const blocked = () => toolInstalling(getStatus()) || ['ready', 'checking'].includes(getStatus()?.state);
  button.addEventListener('click', () => {
    if (!button.disabled && !blocked()) install();
  }, options);
  function sync(pending = false) {
    const ready = getStatus()?.state === 'ready';
    button.textContent = ready ? name + ' installed' : 'Install ' + name;
    button.disabled = pending || blocked();
    if (destination) destination.disabled = button.disabled;
  }
  sync(true);
  return sync;
}

export function bindMpvSection(root, { isDisposed: parentDisposed = () => false, onStatus } = {}) {
  const listeners = new AbortController();
  const isDisposed = () => listeners.signal.aborted || parentDisposed();
  const summary = root.querySelector('[data-mpv-summary]');
  const stateLabel = root.querySelector('[data-mpv-state]');
  const detail = root.querySelector('[data-mpv-detail]');
  const progress = root.querySelector('[data-mpv-progress]');
  const progressBar = root.querySelector('[data-mpv-progress-bar]');
  const destination = root.querySelector('[data-mpv-destination]');
  const installButton = root.querySelector('[data-act="mpv-install"]');
  const cancelButton = root.querySelector('[data-act="mpv-cancel"]');
  const removeButton = root.querySelector('[data-act="mpv-remove"]');
  const note = root.querySelector('[data-mpv-note]');
  const toggle = root.querySelector('input[data-field="useMpvForLocalVideo"]');
  if (!stateLabel || !installButton || !toggle) return { destroy() {} };
  let timer = 0;
  let last = null;
  let refreshGeneration = 0;
  let mutating = false;

  function percent(status) {
    return Math.max(0, Math.min(100, Math.round((Number(status?.progress) || 0) * 100)));
  }

  function render(status) {
    if (isDisposed()) return;
    last = status;
    onStatus?.(status);
    const installing = toolInstalling(status);
    const cancelling = status?.cancel_requested === true;
    const failed = status?.state === 'error';
    let label = 'MPV not installed';
    let badge = 'missing';
    if (status?.state === 'ready') {
      label = status.version ? `MPV installed (${status.version})` : 'MPV installed';
      badge = 'ready';
    } else if (installing) {
      label = cancelling ? 'Cancelling MPV installation...' : `Installing MPV (${percent(status)}%)...`;
      badge = 'installing';
    } else if (status?.state === 'cancelled') {
      label = 'MPV installation cancelled';
      badge = 'cancelled';
    } else if (failed) {
      label = status.error?.message || status.actionable_reason || 'MPV could not be installed.';
      badge = 'error';
    }
    if (stateLabel.textContent !== label) stateLabel.textContent = label;
    stateLabel.dataset.state = badge;
    if (summary) {
      const text = cancelling ? 'Cancelling MPV installation...'
        : installing ? 'Downloading the official Windows x86_64 build.'
          : status?.state === 'ready' ? 'MPV is ready for local video.' : label;
      if (summary.textContent !== text) summary.textContent = text;
    }
    if (detail) detail.textContent = [status?.version, status?.mpv_path].filter(Boolean).join(' | ');
    renderInstallProgress(progress, progressBar, installing, percent(status));
    syncActions();
    if (note) note.hidden = status?.embedded_supported !== false;
    if (installing && !mutating) schedule();
  }

  function syncActions() {
    const installing = toolInstalling(last);
    syncInstall(mutating);
    if (cancelButton) {
      cancelButton.hidden = !installing;
      cancelButton.disabled = mutating || last?.cancel_requested === true;
    }
    if (removeButton) {
      removeButton.disabled = mutating || installing || last?.managed !== true || last?.state !== 'ready';
    }
    if (destination && last?.state === 'ready' && last.managed && ['portable', 'user'].includes(last.source)) {
      destination.value = last.source;
    }
  }

  function renderError(error) {
    if (isDisposed()) return;
    syncActions();
    if (toolInstalling(last) && !mutating) schedule();
    const message = error?.message || 'MPV status could not be checked.';
    if (summary) summary.textContent = message;
    if (last?.state !== 'ready') {
      stateLabel.textContent = message;
      stateLabel.dataset.state = 'error';
    }
  }

  async function refresh(whileMutating = false) {
    if (mutating && !whileMutating) return;
    const generation = ++refreshGeneration;
    clearTimeout(timer);
    timer = 0;
    try {
      const status = await refreshMpvStatus();
      if (!isDisposed() && generation === refreshGeneration) render(status);
    } catch (error) {
      const cached = getCachedMpvStatus();
      if (!isDisposed() && generation === refreshGeneration) {
        if (!last && cached && !whileMutating) render(cached);
        else renderError(error);
      }
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!isDisposed()) timer = setTimeout(refresh, 750);
  }

  async function run(action) {
    if (mutating || isDisposed()) return;
    mutating = true;
    ++refreshGeneration;
    clearTimeout(timer);
    syncActions();
    try {
      const status = await action();
      if (status) render({ embedded_supported: last?.embedded_supported, ...status });
      await refresh(true);
    } catch (error) {
      if (['NO_ACTIVE_INSTALL', 'INSTALL_ACTIVE'].includes(error?.code)) await refresh(true);
      else renderError(error);
    } finally {
      mutating = false;
      if (!isDisposed()) {
        syncActions();
        if (toolInstalling(last)) schedule();
      }
    }
  }

  toggle.checked = getState().settings.useMpvForLocalVideo !== false;
  toggle.addEventListener('change', () => saveSettings({ useMpvForLocalVideo: toggle.checked }), { signal: listeners.signal });
  const syncInstall = bindToolInstall('MPV', installButton, destination, () => last, () => {
    const where = destination?.value === 'user' ? 'user' : 'portable';
    run(() => startMpvInstall(where));
  }, { signal: listeners.signal });
  cancelButton?.addEventListener('click', () => {
    if (toolInstalling(last) && !cancelButton.disabled) run(() => cancelMpvInstall());
  }, { signal: listeners.signal });
  removeButton?.addEventListener('click', () => {
    if (removeButton.disabled || last?.managed !== true || last.state !== 'ready') return;
    run(async () => {
      const status = await uninstallMpv(last.source);
      emit('mpv-removed');
      return status;
    });
  }, { signal: listeners.signal });
  refresh();
  return {
    refresh,
    destroy() {
      listeners.abort();
      clearTimeout(timer);
      timer = 0;
    },
  };
}
