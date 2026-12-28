import { saveSettings } from '../../state.js';
import { openDownloadsFolder } from '../../download-client.js';
import { saveProfileHandoff, suspendProfileRetries } from '../../profile-transfer.js';
import {
  FFMPEG_APPROX_SIZE, FFMPEG_PROVIDER, FFMPEG_VERSION_FAMILY, cancelFfmpegInstall, getFfmpegStatus, getRuntimeStatus,
  removeManagedFfmpeg, repairFfmpeg, saveServerPort, startFfmpegInstall,
} from '../../ffmpeg-client.js';
import {
  mpvSettingsSectionHtml, toolInstalling, renderInstallProgress, bindToolInstall, bindMpvSection,
} from '../mpv-section.js';

export function renderToolsTabHtml() {
  return {
    server: `
        <section data-server-settings>
          <h3>Local server</h3>
          <div class="row">
            <div>
              <label for="settings-server-port">Local port</label>
              <span class="description">Used only by World Media's localhost server. Your profile follows a saved port change; common development ports are avoided by default.</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end;">
              <input id="settings-server-port" type="number" min="1024" max="65535" step="1" inputmode="numeric" autocomplete="off" aria-describedby="settings-server-port-status" />
              <button class="btn" type="button" data-act="save-server-port">Save for next launch</button>
            </div>
          </div>
          <p id="settings-server-port-status" class="description" data-server-port-status role="status" aria-live="polite">Checking current port\u2026</p>
        </section>`,
    capture: `
        <section data-capture-settings>
          <h3>Capture &amp; storage</h3>
          <p class="tool-disclosure">
            Finite originals download beside the app. You can record multiple live streams at once.
            Select the red dot and count in the top bar to stop individual recordings.
            Each recording uses a separate connection and applies the EQ you hear when you press Record.
            Stop recording finalizes MP3 audio or H.264/AAC MP4 video.
            A read-only portable folder disables media downloads; choose LocalAppData explicitly for managed
            FFmpeg tools. Capture only content you have permission to save.
          </p>
          <div class="row">
            <div>
              <label for="settings-recording-enabled">Recorder</label>
              <span class="description">Turn off to prevent new recordings. Use the count in the top bar to stop recordings already in progress. Downloads remain available.</span>
            </div>
            <input id="settings-recording-enabled" type="checkbox" class="switch" data-field="recordingEnabled" />
          </div>
          <div class="row">
            <div>
              <label for="recording-quality">Recording quality</label>
              <span class="description">Applies immediately to the next audio or video recording.</span>
            </div>
            <select id="recording-quality" data-field="recordingQuality">
              <option value="compact">Compact \u2014 96 kbps / 480p</option>
              <option value="balanced">Balanced \u2014 160 kbps / 720p</option>
              <option value="high">High \u2014 256 kbps / 1080p</option>
            </select>
          </div>
          <div class="runtime-card" data-runtime-card aria-live="polite">
            <div class="runtime-path"><span>Portable root</span><code data-runtime-portable>Checking\u2026</code></div>
            <div class="runtime-path"><span>Downloads</span><code data-runtime-downloads>Checking\u2026</code></div>
            <div class="runtime-path"><span>FFmpeg tools</span><code data-runtime-tools>Checking\u2026</code></div>
            <div class="runtime-card-footer">
              <span class="tool-status" data-runtime-writable>Checking writability</span>
              <button class="btn" type="button" data-act="open-downloads">Open downloads</button>
            </div>
          </div>
        </section>`,
    ffmpeg: `
        <section data-ffmpeg-section>
          <h3>Recording tools</h3>
          <div class="tool-card">
            <div class="tool-card-head">
              <div>
                <label>FFmpeg</label>
                <span class="description" data-ffmpeg-summary>Checking for a capable installation...</span>
              </div>
              <span class="tool-status" data-ffmpeg-state role="status" aria-live="polite">Checking</span>
            </div>
            <div class="tool-detail" data-ffmpeg-detail></div>
            <div class="tool-progress" data-ffmpeg-progress role="progressbar" aria-label="FFmpeg download progress" hidden>
              <span data-ffmpeg-progress-bar></span>
            </div>
            <p class="tool-disclosure">
              Managed install: <strong>${FFMPEG_VERSION_FAMILY}</strong> from
              <a href="https://github.com/${FFMPEG_PROVIDER}" target="_blank" rel="noreferrer">${FFMPEG_PROVIDER}</a>
              (${FFMPEG_APPROX_SIZE}). This GPL build is downloaded only after confirmation, verified against
              GitHub's SHA-256 digest, and includes its license and source record.
              <a href="https://ffmpeg.org/legal.html" target="_blank" rel="noreferrer">FFmpeg legal information</a>.
            </p>
            <div class="tool-actions">
              <select data-ffmpeg-destination aria-label="FFmpeg installation destination">
                <option value="portable">Portable - next to this app</option>
                <option value="LocalAppData">LocalAppData - per-user fallback</option>
              </select>
              <button class="btn btn-primary" type="button" data-act="ffmpeg-install">Install FFmpeg</button>
              <button class="btn" type="button" data-act="ffmpeg-repair" aria-label="Repair FFmpeg" hidden>Repair</button>
              <button class="btn" type="button" data-act="ffmpeg-cancel" aria-label="Cancel FFmpeg installation" hidden>Cancel</button>
              <button class="btn btn-danger" type="button" data-act="ffmpeg-remove" hidden>Remove managed copy</button>
            </div>
            <span class="description" data-ffmpeg-destination-note></span>
          </div>
        </section>`,
    mpv: `
        ${mpvSettingsSectionHtml()}`,
  };
}

export function bindToolsTab(root, state) {
  const recorderToggle = root.querySelector('input[data-field="recordingEnabled"]');
  recorderToggle.checked = state.settings.recordingEnabled !== false;

  const qualitySel = root.querySelector('select[data-field="recordingQuality"]');
  qualitySel.value = state.settings.recordingQuality;
  qualitySel.disabled = !recorderToggle.checked;
  recorderToggle.addEventListener('change', () => {
    qualitySel.disabled = !recorderToggle.checked;
    saveSettings({ recordingEnabled: recorderToggle.checked });
  });
  qualitySel.addEventListener('change', () => saveSettings({ recordingQuality: qualitySel.value }));

  const destination = root.querySelector('[data-ffmpeg-destination]');
  const summary = root.querySelector('[data-ffmpeg-summary]');
  const stateLabel = root.querySelector('[data-ffmpeg-state]');
  const detail = root.querySelector('[data-ffmpeg-detail]');
  const progress = root.querySelector('[data-ffmpeg-progress]');
  const progressBar = root.querySelector('[data-ffmpeg-progress-bar]');
  const installButton = root.querySelector('[data-act="ffmpeg-install"]');
  const repairButton = root.querySelector('[data-act="ffmpeg-repair"]');
  const cancelButton = root.querySelector('[data-act="ffmpeg-cancel"]');
  const removeButton = root.querySelector('[data-act="ffmpeg-remove"]');
  const destinationNote = root.querySelector('[data-ffmpeg-destination-note]');
  const runtimePortable = root.querySelector('[data-runtime-portable]');
  const runtimeDownloads = root.querySelector('[data-runtime-downloads]');
  const runtimeTools = root.querySelector('[data-runtime-tools]');
  const runtimeWritable = root.querySelector('[data-runtime-writable]');
  const openDownloads = root.querySelector('[data-act="open-downloads"]');
  const serverPortInput = root.querySelector('#settings-server-port');
  const saveServerPortButton = root.querySelector('[data-act="save-server-port"]');
  const serverPortStatus = root.querySelector('[data-server-port-status]');
  let ffmpegTimer = 0;
  let toolGeneration = 0;
  let lastToolStatus = null;
  let toolMutating = false;
  let precacheControl = null;
  let disposed = false;
  const mpvSection = bindMpvSection(root, {
    isDisposed: () => disposed,
    onStatus: (status) => precacheControl?.setMpvStatus(status),
  });

  function selectedDestination() { return destination.value; }

  function confirmationText(action) {
    const location = selectedDestination() === 'portable'
      ? 'the tools folder next to World Media'
      : 'your LocalAppData WorldMediaWindows tools folder';
    return `${action} ${FFMPEG_VERSION_FAMILY} from ${FFMPEG_PROVIDER}?\n\n`
      + `Download size: ${FFMPEG_APPROX_SIZE}.\nDestination: ${location}.\n`
      + 'License: GPL. The archive SHA-256 digest, required recording capabilities, and included license are verified before activation.';
  }

  function renderToolStatus(status) {
    if (disposed) return;
    window.clearTimeout(ffmpegTimer);
    lastToolStatus = status;
    const installing = toolInstalling(status);
    const cancelling = status.cancel_requested === true;
    const nextStateLabel = cancelling && status.state !== 'ready' ? 'Cancelling'
      : status.state.charAt(0).toUpperCase() + status.state.slice(1);
    if (stateLabel.textContent !== nextStateLabel) stateLabel.textContent = nextStateLabel;
    stateLabel.dataset.state = status.state;
    summary.textContent = cancelling ? 'Cancelling FFmpeg installation...'
      : installing && status.state === 'ready' ? 'Downloading a managed FFmpeg replacement.'
        : status.state === 'ready' ? `${status.source} toolchain is ready for recording.`
          : (status.error?.message || status.actionable_reason || 'A capable FFmpeg toolchain is not available.');
    detail.textContent = [status.version, status.ffmpeg_path].filter(Boolean).join(' | ');
    renderInstallProgress(progress, progressBar, installing, Math.round((status.progress || 0) * 100));
    syncToolActions();
    precacheControl?.setFfmpegStatus(status);
    if (installing && !toolMutating) scheduleToolRefresh();
  }

  function syncToolActions() {
    const status = lastToolStatus;
    const installing = toolInstalling(status);
    syncFfmpegInstall(toolMutating);
    repairButton.hidden = installing || !['error', 'cancelled'].includes(status?.state);
    repairButton.disabled = toolMutating || repairButton.hidden;
    cancelButton.hidden = !installing;
    cancelButton.disabled = toolMutating || status?.cancel_requested === true;
    removeButton.hidden = status?.state !== 'ready' || !status.managed
      || !['portable', 'LocalAppData'].includes(status.source);
    removeButton.disabled = toolMutating || installing || removeButton.hidden;
    if (!removeButton.hidden) destination.value = status.source;
  }

  function renderToolError(error) {
    if (disposed) return;
    syncToolActions();
    if (toolInstalling(lastToolStatus) && !toolMutating) scheduleToolRefresh();
    if (lastToolStatus?.state !== 'ready') {
      stateLabel.textContent = 'Unavailable';
      stateLabel.dataset.state = 'error';
    }
    summary.textContent = error?.message || 'FFmpeg status could not be checked.';
  }

  async function refreshToolStatus(whileMutating = false) {
    if (toolMutating && !whileMutating) return;
    const generation = ++toolGeneration;
    window.clearTimeout(ffmpegTimer);
    try {
      const status = await getFfmpegStatus();
      if (!disposed && generation === toolGeneration) renderToolStatus(status);
    } catch (error) {
      if (!disposed && generation === toolGeneration) renderToolError(error);
    }
  }

  function scheduleToolRefresh() {
    window.clearTimeout(ffmpegTimer);
    if (!disposed) ffmpegTimer = window.setTimeout(refreshToolStatus, 750);
  }

  async function runToolAction(action) {
    if (toolMutating || disposed) return;
    toolMutating = true;
    ++toolGeneration;
    window.clearTimeout(ffmpegTimer);
    syncToolActions();
    try {
      const status = await action();
      if (!disposed) renderToolStatus(status);
    } catch (error) {
      if (['NO_ACTIVE_INSTALL', 'INSTALL_ACTIVE'].includes(error?.code)) await refreshToolStatus(true);
      else if (!disposed) renderToolError(error);
    } finally {
      toolMutating = false;
      if (!disposed) {
        syncToolActions();
        if (toolInstalling(lastToolStatus)) scheduleToolRefresh();
      }
    }
  }

  const syncFfmpegInstall = bindToolInstall('FFmpeg', installButton, destination, () => lastToolStatus, () => {
    if (confirm(confirmationText('Install'))) {
      runToolAction(() => startFfmpegInstall(selectedDestination()));
    }
  });
  repairButton.addEventListener('click', () => {
    if (repairButton.disabled || repairButton.hidden) return;
    if (confirm(confirmationText('Repair'))) {
      runToolAction(() => repairFfmpeg(selectedDestination()));
    }
  });
  cancelButton.addEventListener('click', () => {
    if (toolInstalling(lastToolStatus) && !cancelButton.disabled) runToolAction(() => cancelFfmpegInstall());
  });
  removeButton.addEventListener('click', () => {
    const source = lastToolStatus?.source;
    if (!removeButton.disabled && !removeButton.hidden && confirm(`Remove only the managed FFmpeg copy from ${source}?`)) {
      destination.value = source;
      runToolAction(() => removeManagedFfmpeg(source));
    }
  });

  saveServerPortButton.addEventListener('click', async () => {
    const requested = Number(serverPortInput.value);
    if (!Number.isInteger(requested) || requested < 1024 || requested > 65535) {
      serverPortStatus.textContent = 'Enter a whole port number from 1024 through 65535.';
      serverPortStatus.dataset.state = 'error';
      serverPortInput.focus();
      return;
    }
    saveServerPortButton.disabled = true;
    serverPortStatus.textContent = 'Saving your profile and local server port\u2026';
    serverPortStatus.dataset.state = 'checking';
    // No automatic retry starts while the port change writes the profile.
    const resumeRetries = suspendProfileRetries();
    try {
      await saveProfileHandoff();
      const saved = await saveServerPort(requested);
      const nextPort = Number(saved?.next_launch_port);
      serverPortInput.value = Number.isInteger(nextPort) ? String(nextPort) : String(requested);
      serverPortStatus.textContent = `Saved port ${serverPortInput.value}. Restart World Media to use it.`;
      serverPortStatus.dataset.state = 'ready';
    } catch (error) {
      serverPortStatus.textContent = error?.message || 'Local server port could not be saved.';
      serverPortStatus.dataset.state = 'error';
    } finally {
      resumeRetries();
      if (!disposed) saveServerPortButton.disabled = false;
    }
  });

  getRuntimeStatus().then((runtime) => {
    if (disposed) return;
    runtimePortable.textContent = runtime.portable_root;
    runtimeDownloads.textContent = runtime.downloads_root;
    runtimeTools.textContent = runtime.tools_root;
    runtimeWritable.textContent = runtime.portable_writable ? 'Portable writable' : 'Portable read-only';
    runtimeWritable.dataset.state = runtime.portable_writable ? 'ready' : 'error';
    const activePort = Number.isInteger(runtime.server_port) ? runtime.server_port : null;
    const nextPort = Number.isInteger(runtime.next_launch_port) ? runtime.next_launch_port : null;
    if (nextPort) serverPortInput.value = String(nextPort);
    if (activePort && nextPort) {
      serverPortStatus.textContent = activePort === nextPort
        ? `Using local port ${activePort}.`
        : `Using local port ${activePort}; port ${nextPort} is saved for next launch.`;
      serverPortStatus.dataset.state = 'ready';
    } else {
      serverPortStatus.textContent = 'Local server port unavailable.';
      serverPortStatus.dataset.state = 'error';
    }
    if (!runtime.portable_writable) {
      if (lastToolStatus?.state !== 'ready' && !toolMutating && !toolInstalling(lastToolStatus)) {
        destination.value = 'LocalAppData';
      }
      destinationNote.textContent = 'The portable location may be read-only. LocalAppData is available.';
    } else {
      destinationNote.textContent = 'Portable is writable. You may explicitly choose LocalAppData instead.';
    }
  }).catch(() => {
    if (disposed) return;
    runtimePortable.textContent = 'Unavailable';
    runtimeDownloads.textContent = 'Unavailable';
    runtimeTools.textContent = 'Unavailable';
    runtimeWritable.textContent = 'Runtime status unavailable';
    runtimeWritable.dataset.state = 'error';
    destinationNote.textContent = 'Choose a destination; writability is verified before download.';
    serverPortStatus.textContent = 'Local server port unavailable.';
    serverPortStatus.dataset.state = 'error';
  });
  openDownloads.addEventListener('click', async () => {
    openDownloads.disabled = true;
    try {
      await openDownloadsFolder();
      if (disposed) return;
      runtimeWritable.textContent = 'Downloads folder opened';
      runtimeWritable.dataset.state = 'ready';
    } catch (error) {
      if (disposed) return;
      runtimeWritable.textContent = error?.message || 'Downloads folder could not be opened';
      runtimeWritable.dataset.state = 'error';
    } finally {
      if (!disposed) openDownloads.disabled = false;
    }
  });
  refreshToolStatus();

  return {
    selectedDestination,
    refreshToolStatus,
    refreshMpv: () => mpvSection.refresh?.(),
    connectPrecache(control) {
      precacheControl = control;
      if (lastToolStatus) precacheControl.setFfmpegStatus(lastToolStatus);
    },
    destroy() {
      disposed = true;
      window.clearTimeout(ffmpegTimer);
      mpvSection.destroy();
    },
  };
}
