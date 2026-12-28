/**
 * Settings modal. Mounted on demand.
 */

import {
  getState, emit, saveSettings, setShowExplicitContent, setSourceEnabled, clearCache, subscribe,
  LIBRARY_CARD_SIZES, LIBRARY_CARD_SIZE_LABELS, normalizeLibraryCardSize,
} from './state.js';
import { clearCachedUpdateCheck, getCachedUpdateCheck, hasAvailableUpdate, runSharedUpdateCheck, subscribeUpdateStatus } from './update-status.js';
import { clearFilmMetadataCache } from './film-metadata.js';
import { bindTourReplay } from './guided-tour.js';
import {
  COMPUTER_LOCK_EVENT, createComputerMediaLock, hasComputerMediaLock, isComputerMediaLocked,
  lockComputerMediaNow, markComputerMediaUnlocked, unlockComputerMedia, validateComputerLockSecret, verifyComputerMediaLock,
} from './computer-lock.js';
import { loudnessStatus, manualLoudness } from './loudness-schedule.js';
import { SOURCES } from './sources.js';
import { openDownloadsFolder } from './download-client.js';
import { THEME_OPTIONS } from './themes.js';
import { flushProfileHandoff, saveProfileHandoff, suspendProfileRetries } from './profile-transfer.js';
import { bindShaderPackSettings } from '../visualizer/shader-packs-panel.js';
import { bindPackControls } from './packs.js';
import { bindBackupControls } from './backup.js';
import { STATION_IMAGES_HINT, bindStationImageControls } from './station-images.js';
import { getPlaylistItems, playlistsLoaded } from './playlists.js';
import { controlRequest } from './capture-client.js';
import {
  cancelComputerPrecache,
  getComputerPrecacheStatus,
  startComputerPrecache,
} from './computer-client.js';
import { notifyArtPurged } from './computer-library.js';
import { clearRecentPlays, RecentPlaysClearError, RECENT_PLAYS_CLEAR_FAILED } from './recent-plays-store.js';
import { TUNER_CARD_SIZES, TUNER_CARD_SIZE_LABELS, normalizeTunerCardSize } from './tuner-card-size.js';
import { TOP_TABS, isTabShown } from './top-tabs.js';
import { TUNER_BACKGROUND_RELEASED, TUNER_BACKGROUND_TEXT } from './tuner-background.js';
import { BEST_STREAM_MODES, BEST_STREAM_MODE_LABELS, bestStreamMode } from './best-stream.js';
import {
  LEVELLING_MODES, LEVELLING_PREAMP_MIN, LEVELLING_PREAMP_MAX, levellingMode, levellingPreamp,
} from './computer-levelling.js';
import {
  PROCESSOR_LIMIT_MAX, PROCESSOR_LIMIT_MIN, PROCESSOR_LIMIT_STEP, PROCESSOR_USE_LABELS, PROCESSOR_USE_LEVELS,
  normalizeProcessorLimit, normalizeProcessorUse, processorBudget,
} from './processor-budget.js';
import {
  FFMPEG_APPROX_SIZE,
  FFMPEG_PROVIDER,
  FFMPEG_VERSION_FAMILY,
  cancelFfmpegInstall,
  getFfmpegStatus,
  getRuntimeStatus,
  removeManagedFfmpeg,
  repairFfmpeg,
  saveServerPort,
  startFfmpegInstall,
} from './ffmpeg-client.js';
import {
  cancelMpvInstall, getCachedMpvStatus, refreshMpvStatus, startMpvInstall, uninstallMpv,
} from './mpv-client.js';

const BEST_STREAM_DESCRIPTIONS = {
  listed: 'starts with the best listed stream and tries the next if it fails or is slow to start.',
  auto: 'does the same and looks for a better stream in other radio directory entries. It can use one on a later start if both streams match on two different songs.',
  off: 'tries the first two listed streams together and plays whichever answers first.',
};

const VERSION = '0.2.107';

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

function toolInstalling(status) {
  return status?.installing === true || status?.state === 'installing';
}

function renderInstallProgress(progress, bar, installing, percent) {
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

export function bindComputerLockControls(root) {
  let disposed = false;
  const lockStatusEl = root.querySelector('[data-computer-lock-status]');
  const lockSetBtn = root.querySelector('[data-act="computer-lock-set"]');
  const lockNowBtn = root.querySelector('[data-act="computer-lock-now"]');
  const lockUnlockBtn = root.querySelector('[data-act="computer-lock-unlock"]');
  const lockChangeBtn = root.querySelector('[data-act="computer-lock-change"]');
  const lockRemoveBtn = root.querySelector('[data-act="computer-lock-remove"]');
  const lockForm = root.querySelector('[data-computer-lock-form]');
  const lockCurrentInput = lockForm?.querySelector('[data-role="lock-current"]');
  const lockNextInput = lockForm?.querySelector('[data-role="lock-next"]');
  const lockConfirmInput = lockForm?.querySelector('[data-role="lock-confirm"]');
  const lockFeedbackEl = lockForm?.querySelector('[data-role="lock-feedback"]');
  const lockSaveBtn = lockForm?.querySelector('[data-role="lock-save"]');
  const lockCancelBtn = lockForm?.querySelector('[data-act="computer-lock-cancel"]');
  let lockFormMode = '';
  let formSession = 0;
  const submitLabels = { set: 'Save lock', change: 'Update lock', remove: 'Remove lock', unlock: 'Unlock' };

  function closeLockForm() {
    formSession++;
    if (lockSaveBtn) lockSaveBtn.disabled = false;
    lockFormMode = '';
    if (!lockForm) return;
    lockForm.hidden = true;
    if (lockCurrentInput) lockCurrentInput.value = '';
    if (lockNextInput) lockNextInput.value = '';
    if (lockConfirmInput) lockConfirmInput.value = '';
    if (lockFeedbackEl) lockFeedbackEl.textContent = '';
  }

  function openLockForm(mode) {
    if (!lockForm || lockSaveBtn?.disabled) return;
    formSession++;
    lockFormMode = mode;
    lockForm.hidden = false;
    if (lockCurrentInput) {
      lockCurrentInput.value = '';
      lockCurrentInput.hidden = mode === 'set';
    }
    const needNew = mode === 'set' || mode === 'change';
    if (lockNextInput) {
      lockNextInput.value = '';
      lockNextInput.hidden = !needNew;
    }
    if (lockConfirmInput) {
      lockConfirmInput.value = '';
      lockConfirmInput.hidden = !needNew;
    }
    if (lockSaveBtn) lockSaveBtn.textContent = submitLabels[mode];
    if (lockFeedbackEl) lockFeedbackEl.textContent = '';
    (mode === 'set' ? lockNextInput : lockCurrentInput)?.focus?.();
  }

  function syncLockControls(settings = getState().settings) {
    if (!lockStatusEl) return;
    const enabled = hasComputerMediaLock(settings);
    const locked = isComputerMediaLocked(settings);
    lockStatusEl.textContent = enabled
      ? (locked ? 'Enabled (Locked). Unlock here or in the Computer tab.' : 'Enabled (Unlocked for this session).')
      : 'Off. Require a PIN or password to open or play files in the Computer tab.';
    if (lockSetBtn) lockSetBtn.hidden = enabled;
    if (lockNowBtn) lockNowBtn.hidden = !enabled || locked;
    if (lockUnlockBtn) lockUnlockBtn.hidden = !enabled || !locked;
    if (lockChangeBtn) lockChangeBtn.hidden = !enabled;
    if (lockRemoveBtn) lockRemoveBtn.hidden = !enabled;
  }

  lockSetBtn?.addEventListener('click', () => openLockForm('set'));
  lockUnlockBtn?.addEventListener('click', () => openLockForm('unlock'));
  lockChangeBtn?.addEventListener('click', () => openLockForm('change'));
  lockRemoveBtn?.addEventListener('click', () => openLockForm('remove'));
  lockCancelBtn?.addEventListener('click', closeLockForm);
  lockNowBtn?.addEventListener('click', () => {
    closeLockForm();
    lockComputerMediaNow();
  });
  lockForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (disposed || !lockFormMode || !lockSaveBtn || lockSaveBtn.disabled) return;
    lockSaveBtn.disabled = true;
    const mode = lockFormMode;
    const mySession = formSession;
    const currentLock = getState().settings.computerMediaLock;
    const originalHash = currentLock?.hash;
    const stale = () => disposed || mySession !== formSession
      || originalHash !== getState().settings.computerMediaLock?.hash;
    if (mode === 'set' && originalHash) {
      closeLockForm();
      return;
    }
    if (lockFeedbackEl) lockFeedbackEl.textContent = '';
    try {
      if (mode !== 'set') {
        const current = lockCurrentInput?.value || '';
        const ok = mode === 'unlock'
          ? await unlockComputerMedia(current, () => getState().settings, {
            shouldCommit: () => !disposed && lockFormMode === 'unlock' && mySession === formSession,
          })
          : await verifyComputerMediaLock(current, currentLock);
        if (stale()) return;
        if (!ok) {
          if (lockFeedbackEl) lockFeedbackEl.textContent = mode === 'unlock'
            ? 'Incorrect PIN or password.' : 'Current PIN or password is incorrect.';
          lockCurrentInput?.focus?.();
          return;
        }
        if (mode === 'unlock') {
          closeLockForm();
          return;
        }
      }
      let lock = null;
      if (mode !== 'remove') {
        const nextSecret = lockNextInput?.value || '';
        const err = validateComputerLockSecret(nextSecret);
        if (err) {
          if (lockFeedbackEl) lockFeedbackEl.textContent = err;
          lockNextInput?.focus?.();
          return;
        }
        if (nextSecret !== (lockConfirmInput?.value || '')) {
          if (lockFeedbackEl) lockFeedbackEl.textContent = 'Entries do not match.';
          lockConfirmInput?.focus?.();
          return;
        }
        lock = await createComputerMediaLock(nextSecret);
        if (stale()) return;
      }
      // Both synchronous notifications must see the new settings and matching session.
      markComputerMediaUnlocked(lock, { silent: true });
      saveSettings({ computerMediaLock: lock });
      emit(COMPUTER_LOCK_EVENT, { locked: false });
      closeLockForm();
    } catch (error) {
      if (!stale() && lockFeedbackEl) lockFeedbackEl.textContent = error?.message || 'Could not save PIN or password.';
    } finally {
      if (!disposed && mySession === formSession) lockSaveBtn.disabled = false;
    }
  });
  syncLockControls();
  const unsubscribeLock = subscribe(COMPUTER_LOCK_EVENT, ({ locked } = {}) => {
    if (locked && lockFormMode) closeLockForm();
    syncLockControls();
  });
  const unsubscribeLockSettings = subscribe('settings-change', (next) => syncLockControls(next));
  return () => {
    disposed = true;
    formSession++;
    unsubscribeLock();
    unsubscribeLockSettings();
  };
}

export const SETTINGS_TABS = [
  { id: 'appearance', label: 'Appearance', sections: ['appearance'] },
  { id: 'playback', label: 'Playback', sections: ['playback', 'processor'] },
  { id: 'content', label: 'Content', sections: ['content', 'sources'] },
  { id: 'tools', label: 'Tools', sections: ['mpv', 'ffmpeg', 'capture', 'server'] },
  { id: 'storage', label: 'Storage', sections: ['data', 'storage'] },
  { id: 'about', label: 'About', sections: ['about'] },
];

let lastSettingsTab = 'appearance';

export function resetSettingsTabForTests() {
  lastSettingsTab = 'appearance';
}

function buildModal() {
  const state = getState();
  const previousFocus = document.activeElement;

  const root = document.createElement('div');
  root.className = 'modal-backdrop';
  root.dataset.settingsModal = 'true';
  const cards = {
    appearance: `
        <section>
          <h3>Appearance</h3>
          <div class="row">
            <div>
              <label for="settings-theme">Theme</label>
              <span class="description">Updates immediately. System follows Windows dark/light mode.</span>
            </div>
            <select id="settings-theme" data-field="theme">
              ${THEME_OPTIONS.map(({ id, label }) => `<option value="${id}">${label}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-default-mode">Default mode on launch</label>
              <span class="description">If the chosen tab is hidden, World Media opens Library.</span>
            </div>
            <select id="settings-default-mode" data-field="defaultMode">
              <option value="library">Library</option>
              <option value="tuner">Tuner</option>
              <option value="computer">Computer</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-library-card-size">Library card size</label>
              <span class="description">Size of cards in the Library, Favorites and My Playlists. Updates immediately.</span>
            </div>
            <select id="settings-library-card-size" data-field="libraryCardSize">
              ${LIBRARY_CARD_SIZES.map((id) => `<option value="${id}">${LIBRARY_CARD_SIZE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-hide-move-buttons">Hide card move buttons</label>
              <span class="description">Removes the move buttons from Favorites cards in My order for a cleaner look with more room for pictures and stream details. You can still drag cards to reorder them.</span>
            </div>
            <input id="settings-hide-move-buttons" type="checkbox" class="switch" data-field="hideFavoriteMoveButtons" />
          </div>
          <div class="row">
            <div>
              <label for="settings-tuner-card-size">Tuner card size</label>
              <span class="description">The rows of the Tuner's station list. Every size shows each station's picture, with larger names and thumbnails on Medium and Large. Updates immediately.</span>
            </div>
            <select id="settings-tuner-card-size" data-field="tunerCardSize">
              ${TUNER_CARD_SIZES.map((id) => `<option value="${id}">${TUNER_CARD_SIZE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          ${TUNER_BACKGROUND_RELEASED ? `<div class="row">
            <div>
              <label for="settings-tuner-visualizer">${TUNER_BACKGROUND_TEXT.label}</label>
              <span class="description">${TUNER_BACKGROUND_TEXT.description}</span>
            </div>
            <input id="settings-tuner-visualizer" type="checkbox" class="switch" data-field="tunerVisualizerBackground" />
          </div>` : ''}
          <div class="row">
            <div>
              <label for="settings-sound-meter">Sound meter in the player bar</label>
              <span class="description">Small bars beside EQ that move with the sound, so you can see a station is really playing. They rest while nothing plays. Updates immediately.</span>
            </div>
            <input id="settings-sound-meter" type="checkbox" class="switch" data-field="soundMeter" />
          </div>
          <div class="row">
            <div>
              <label for="settings-tech-details">Show technical source details</label>
              <span class="description">Shows per-source status labels (Pull, Wait, Done, Live, Stale), boxed source names and license notes, and on station cards the stream format and bitrate (such as MP3 \u00b7 128 kbps) once a station has played or its directory lists them. Off keeps the screen simpler; a source's status and a station's format and bitrate still show on hover.</span>
            </div>
            <input id="settings-tech-details" type="checkbox" class="switch" data-field="showTechnicalDetails" />
          </div>
          <fieldset class="settings-tabs-shown">
            <legend>Tabs shown</legend>
            ${Object.entries(TOP_TABS).map(([mode, label]) => `
              <div class="row">
                <label for="settings-tab-${mode}">${label}</label>
                <input id="settings-tab-${mode}" type="checkbox" role="switch" class="switch" data-show-tab="${mode}"${mode === 'library' ? ' disabled' : ''} />
              </div>
            `).join('')}
          </fieldset>
        </section>`,
    playback: `
        <section>
          <h3>Playback</h3>
          <div class="row">
            <div>
              <label for="settings-skip-buttons">10-second skip buttons in player bar</label>
              <span class="description" id="settings-skip-buttons-hint">Show -10s and +10s jump buttons beside Play and Stop for seekable audio, video, and Browser media.</span>
            </div>
            <input id="settings-skip-buttons" type="checkbox" class="switch" data-field="showSkipButtons" aria-describedby="settings-skip-buttons-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-video-flip-button">Horizontal video flip button in player bar</label>
              <span class="description" id="settings-video-flip-button-hint">Show a mirror toggle beside the sound meter to flip video horizontally for local video, IPTV, and Browser video.</span>
            </div>
            <input id="settings-video-flip-button" type="checkbox" class="switch" data-field="showVideoFlipButton" aria-describedby="settings-video-flip-button-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-browser-fullscreen">Browser video full screen</label>
              <span class="description" id="settings-browser-fullscreen-hint">Fill the Browser tab or the entire monitor. Press Esc to exit.</span>
            </div>
            <select id="settings-browser-fullscreen" data-field="browserVideoFullscreen" aria-describedby="settings-browser-fullscreen-hint">
              <option value="in-app">In app</option>
              <option value="whole-screen">Whole screen</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-keep-awake">Keep monitor awake during playback</label>
              <span class="description" id="settings-keep-awake-hint">Keep your screen from sleeping while media or the Visualizer plays. Turn off to follow Windows display sleep (pair with the Sleep timer in the top bar for bedtime TV).</span>
            </div>
            <input id="settings-keep-awake" type="checkbox" class="switch" data-field="keepMonitorAwake" aria-describedby="settings-keep-awake-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-sleep-monitor-off">Turn off monitor when Sleep timer ends</label>
              <span class="description" id="settings-sleep-monitor-off-hint">After the Sleep timer fades out and pauses playback, immediately put the monitor to sleep.</span>
            </div>
            <input id="settings-sleep-monitor-off" type="checkbox" class="switch" data-field="sleepTimerTurnOffMonitor" aria-describedby="settings-sleep-monitor-off-hint" />
          </div>
          <div class="row">
            <div>
              <label for="settings-volume-levelling">Volume levelling</label>
              <span class="description" id="settings-volume-levelling-hint">Evens out loudness between songs from your computer. Album keeps the loudness differences inside an album.</span>
            </div>
            <select id="settings-volume-levelling" data-field="volumeLevelling" aria-describedby="settings-volume-levelling-hint">
              ${Object.entries(LEVELLING_MODES).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
            </select>
          </div>
          <div class="row" data-levelling-preamp hidden>
            <label for="settings-levelling-preamp">Pre-amp</label>
            <select id="settings-levelling-preamp" data-field="levellingPreamp">
              ${Array.from({ length: LEVELLING_PREAMP_MAX - LEVELLING_PREAMP_MIN + 1 }, (_, index) => {
                const db = LEVELLING_PREAMP_MIN + index;
                return `<option value="${db}">${db > 0 ? '+' : ''}${db} dB</option>`;
              }).join('')}
            </select>
          </div>
          <div class="row">
            <div><label for="night-mode">Loudness leveling (Night mode)</label>
              <span class="description" id="night-mode-hint">Smooths loud spikes and quiet passages across IPTV, radio, and local audio for late-night listening. Also toggleable next to Mute.</span></div>
            <input id="night-mode" type="checkbox" class="switch" aria-describedby="night-mode-hint" />
          </div>
          <div class="row"><label for="night-schedule">Automatic night schedule</label>
            <input id="night-schedule" type="checkbox" class="switch" /></div>
          <div class="row"><label for="night-start">Start time</label><input id="night-start" type="time" /></div>
          <div class="row"><label for="night-end">End time</label><input id="night-end" type="time" /></div>
        </section>`,
    content: `
        <section data-content-settings>
          <h3>Content</h3>
          <div class="row">
            <div>
              <label for="settings-show-explicit">Show explicit/NSFW content</label>
              <span class="description">Off by default. Marked items stay hidden until you deliberately enable this setting.</span>
            </div>
            <input id="settings-show-explicit" type="checkbox" class="switch" data-field="showExplicitContent" />
          </div>
          <div class="row" data-computer-lock-row>
            <div>
              <label>Computer media lock (PIN / password)</label>
              <span class="description" data-computer-lock-status>Off. Require a PIN or password to open or play files in the Computer tab.</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
              <button class="btn" type="button" data-act="computer-lock-set">Set PIN / password</button>
              <button class="btn" type="button" data-act="computer-lock-now" hidden>Lock now</button>
              <button class="btn btn-primary" type="button" data-act="computer-lock-unlock" hidden>Unlock</button>
              <button class="btn" type="button" data-act="computer-lock-change" hidden>Change</button>
              <button class="btn" type="button" data-act="computer-lock-remove" hidden>Remove</button>
            </div>
          </div>
          <form class="row" data-computer-lock-form hidden novalidate style="flex-direction:column; align-items:stretch; gap:8px;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="password" data-role="lock-current" autocomplete="off" placeholder="Current PIN or password" aria-label="Current PIN or password" hidden />
              <input type="password" data-role="lock-next" autocomplete="off" placeholder="New PIN or password (4+ chars)" aria-label="New PIN or password" />
              <input type="password" data-role="lock-confirm" autocomplete="off" placeholder="Confirm PIN or password" aria-label="Confirm PIN or password" />
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
              <span class="description" data-role="lock-feedback" role="status" aria-live="polite"></span>
              <div style="display:flex; gap:6px;">
                <button class="btn" type="button" data-act="computer-lock-cancel">Cancel</button>
                <button class="btn btn-primary" type="submit" data-role="lock-save">Save lock</button>
              </div>
            </div>
          </form>
          <div class="row">
            <div>
              <label for="settings-best-stream">Pick the best stream</label>
              <div class="description" id="settings-best-stream-hint">
                When a station or channel lists several streams:
                <ul>
                  ${BEST_STREAM_MODES.map((id) => `<li><strong>${BEST_STREAM_MODE_LABELS[id]}</strong>: ${BEST_STREAM_DESCRIPTIONS[id]}</li>`).join('')}
                </ul>
              </div>
            </div>
            <select id="settings-best-stream" data-field="bestStreamMode" aria-describedby="settings-best-stream-hint">
              ${BEST_STREAM_MODES.map((id) => `<option value="${id}">${BEST_STREAM_MODE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
        </section>`,
    processor: `
        <section data-processor-settings>
          <h3>Processor use</h3>
          <div class="row">
            <div>
              <label for="settings-processor-use">Processor use</label>
              <span class="description" id="settings-processor-use-hint">${PROCESSOR_USE_HINT}
                <a href="#about-processor-use" data-act="processor-about">What this means</a></span>
            </div>
            <select id="settings-processor-use" data-field="processorUse" aria-describedby="settings-processor-use-hint">
              ${PROCESSOR_USE_LEVELS.map((id) => `<option value="${id}">${PROCESSOR_USE_LABELS[id]}</option>`).join('')}
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-processor-limit">Limit (% of the whole processor)</label>
              <span class="processor-limit-hints" data-processor-limit-hints><span class="description" id="settings-processor-limit-hint" data-processor-limit-hint></span><span class="description processor-limit-note" role="status" data-processor-limit-note></span></span>
            </div>
            <input id="settings-processor-limit" type="number" data-field="processorLimit" aria-describedby="settings-processor-limit-hint"
              min="${PROCESSOR_LIMIT_MIN}" max="${PROCESSOR_LIMIT_MAX}" step="${PROCESSOR_LIMIT_STEP}" inputmode="numeric" autocomplete="off" />
          </div>
        </section>`,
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
    sources: `
        <section>
          <h3>Sources</h3>
          ${SOURCES.map((s) => `
            <div class="row">
              <div>
                <label for="src-${s.id}">${s.displayName}</label>
                <span class="description">${s.description} ${s.capabilities.join(' \u00b7 ')}.</span>
              </div>
              <input id="src-${s.id}" type="checkbox" class="switch" data-source="${s.id}" />
            </div>
          `).join('')}
        </section>`,
    data: `
        <section>
          <h3>Data</h3>
          <div class="row backup-row">
            <div>
              <label>Back up my data</label>
              <span id="settings-backup-note" class="description">Saves a .zip in the downloads folder with a copy of your favorites, settings, equalizer curves, song log and imported playlists, plus .m3u8 playlist files that other players can open. Playlist addresses can contain private links or account tokens, so share the backup only with people you trust.</span>
              <span id="settings-backup-status" class="description backup-status" data-backup-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="create-backup" aria-describedby="settings-backup-note settings-backup-status">Back up my data</button>
              <button class="btn" type="button" data-act="backup-open-folder" hidden>Open folder</button>
            </div>
          </div>
          <div class="row backup-row" data-media-packs>
            <div>
              <label>Media Packs (Share &amp; Import)</label>
              <span class="description">Share playlists, favorites and station pictures. Importing adds to your collection.</span>
            </div>
            <div class="backup-actions">
              <button type="button" class="btn" data-pack-export>Export Pack...</button>
              <button type="button" class="btn" data-pack-import>Import Pack...</button>
              <input type="file" accept=".zip" aria-label="Choose media pack" hidden />
              <button type="button" class="btn" data-pack-folder aria-describedby="pack-settings-details" hidden>Open folder</button>
            </div>
            <div id="pack-settings-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">
              <strong class="pack-progress-heading">
                <i class="pack-spinner" aria-hidden="true"></i>
                <span id="pack-busy-title" data-pack-title></span>
              </strong>
              <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-busy-title"></div>
              <span id="pack-settings-details" data-pack-details></span>
              <ul data-pack-checklist aria-label="Media pack results" aria-live="off" tabindex="0"></ul>
              <span data-pack-notice></span>
            </div>
            <dialog class="pack-dialog" aria-labelledby="pack-dialog-title">
              <form novalidate>
                <div class="pack-dialog-fields">
                  <h2 id="pack-dialog-title">Export media pack</h2>
                  <label>Pack name<input name="packName" required maxlength="80" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                  <label>Description (optional)<input name="description" maxlength="240" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" /></label>
                  <p class="description">Public radio and IPTV links are included. Private hosts and embedded logins are always excluded. Links with access tokens are left out by default.</p>
                  <fieldset><legend>Media types</legend>
                    ${[['radio','Radio'], ['tv','TV'], ['audio','Audio'], ['video','Video']].map(([value, label]) =>
                      `<label><input type="checkbox" name="type" value="${value}" checked /> ${label}</label>`).join('')}
                  </fieldset>
                  <fieldset><legend>Playlists</legend><div data-pack-playlists></div></fieldset>
                  <label><input type="checkbox" name="favorites" checked /> Include favorites &amp; chips</label>
                  <label><input type="checkbox" name="images" checked /> Include custom images</label>
                  <label class="pack-private"><input type="checkbox" name="include_tokens" aria-describedby="pack-token-warning" />
                    Include stream links with access tokens (private transfer only)</label>
                  <span class="description" id="pack-token-warning">Transfer Plex X-Plex-Token or signed IPTV links between your own devices. Do not share packs exported with this checked.</span>
                </div>
                <div class="pack-dialog-footer">
                  <div class="pack-dialog-feedback">
                    <p id="pack-dialog-error" class="pack-dialog-error" role="alert"></p>
                    <div data-pack-progress role="group" aria-labelledby="pack-progress-title" tabindex="-1" hidden>
                      <div class="pack-progress-heading">
                        <i class="pack-spinner" aria-hidden="true"></i>
                        <strong id="pack-progress-title">Exporting media pack...</strong>
                        <span role="timer" data-pack-elapsed></span>
                      </div>
                      <div class="pack-progress-track" role="progressbar" aria-labelledby="pack-progress-title"></div>
                    </div>
                  </div>
                  <div class="backup-actions">
                    <button type="button" class="btn" data-pack-cancel>Cancel</button>
                    <button type="submit" class="btn">Export pack</button>
                  </div>
                </div>
              </form>
            </dialog>
          </div>
        </section>`,
    storage: `
        <section>
          <h3>Storage</h3>
          <div class="row backup-row">
            <div>
              <label>Shader Packs</label>
              <span class="description" data-shader-count role="status">Checking installed shaders...</span>
              <span class="description">WebGL2 scenes for the Visualizer. Personal .glsl files go in WorldMediaWindows-data/shaders/.</span>
            </div>
            <div class="backup-actions" data-shader-actions></div>
          </div>
          <div data-shader-manager></div>
          <div class="row backup-row station-images-row" data-station-images>
            <div>
              <label>Station images</label>
              <span id="settings-station-images-note" class="description">${STATION_IMAGES_HINT}</span>
              <span id="settings-station-images-rule" class="description" data-station-images-rule></span>
              <code class="station-images-path" data-station-images-path></code>
              <span id="settings-station-images-status" class="description backup-status" data-station-images-status role="status" aria-live="polite"></span>
              <div class="station-images-problems" data-station-images-problems hidden></div>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="station-images-open" aria-describedby="settings-station-images-note">Open folder</button>
              <button class="btn" type="button" data-act="station-images-refresh" aria-describedby="settings-station-images-status">Refresh</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-save">Save caches on disk</label>
              <span class="description">Keeps catalog, thumbnail, and browser media caches between launches for faster loading. Turn off to automatically clear disposable caches on exit.</span>
            </div>
            <input id="settings-cache-save" type="checkbox" class="switch" data-cache-save checked />
          </div>
          <div class="row backup-row" data-library-precache>
            <div>
              <label>Prepare library (one-touch setup)</label>
              <span id="settings-precache-note" class="description">Installs FFmpeg and MPV if needed, scans your saved folders, and pre-caches embedded artwork and audio waveforms so browsing and playback stay instant.</span>
              <progress data-precache-progress max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
              <div class="precache-meta" data-precache-meta>
                <span class="precache-badge" data-precache-ffmpeg-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-ffmpeg-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-ffmpeg-label>FFmpeg</span>
                </span>
                <span class="precache-badge" data-precache-mpv-badge data-state="pending">
                  <svg class="precache-check-icon" data-precache-mpv-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-mpv-label>MPV</span>
                </span>
                <span class="precache-badge" data-precache-done-scan data-state="pending">
                  <svg class="precache-check-icon" data-precache-scan-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-scan-label>Folders</span>
                </span>
                <span class="precache-badge" data-precache-done-artwork data-state="pending">
                  <svg class="precache-check-icon" data-precache-artwork-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-artwork-label>Artwork</span>
                </span>
                <span class="precache-badge" data-precache-done-waveforms data-state="pending">
                  <svg class="precache-check-icon" data-precache-waveforms-check viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden><polyline points="3.2 8.5 6.6 11.8 12.8 4.4"/></svg>
                  <span data-precache-waveforms-label>Waveforms</span>
                </span>
                <span class="precache-step" data-precache-step hidden></span>
              </div>
              <span id="settings-precache-status" class="description backup-status" data-precache-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn btn-primary" type="button" data-act="precache-start" aria-describedby="settings-precache-note settings-precache-status">Prepare library</button>
              <button class="btn" type="button" data-act="precache-cancel" hidden>Cancel</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-refresh">Catalog cache refresh</label>
              <span class="description">Shows cached Radio &amp; TV lists right away on launch, then quietly refreshes them in the background once older than this to clean out dead streams.</span>
            </div>
            <select id="settings-cache-refresh" data-cache-refresh>
              <option value="0">Every launch</option>
              <option value="1">1 hour</option>
              <option value="3">3 hours</option>
              <option value="6" selected>6 hours</option>
              <option value="12">12 hours</option>
              <option value="24">24 hours</option>
              <option value="72">3 days</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-age">Auto-dump old caches</label>
              <span class="description">Automatically removes cached files older than this on startup.</span>
            </div>
            <select id="settings-cache-age" data-cache-age>
              <option value="0">Off</option>
              <option value="3">3 days</option>
              <option value="7">7 days</option>
              <option value="14" selected>14 days</option>
              <option value="30">30 days</option>
              <option value="60">60 days</option>
            </select>
          </div>
          <div class="row">
            <div>
              <label for="settings-cache-size">Cache size limit</label>
              <span class="description">Oldest cached files are dropped first once disposable caches exceed this size.</span>
            </div>
            <select id="settings-cache-size" data-cache-size>
              <option value="100">100 MB</option>
              <option value="250">250 MB</option>
              <option value="500" selected>500 MB</option>
              <option value="1024">1 GB</option>
              <option value="2048">2 GB</option>
              <option value="0">Unlimited</option>
            </select>
          </div>
          <div class="row backup-row">
            <div>
              <label>Purge disposable cache</label>
              <span class="description">Clears Recently Played history, catalog snapshots, cached thumbnails, and browser disk cache. Keeps favorites, playlists, settings, and saved logins.</span>
              <span class="description backup-status" data-cache-status role="status" aria-live="polite">Checking cache size...</span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="purge-cache">Purge cache</button>
            </div>
          </div>
          <div class="row">
            <div>
              <label>Reset saved profile &amp; favorites</label>
              <span class="description">Removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools are kept.</span>
            </div>
            <button class="btn btn-danger" type="button" data-act="clear-cache">Reset profile</button>
          </div>
          <p class="clear-cache-status" data-clear-cache-status role="status" aria-live="polite" hidden></p>
        </section>`,
    about: `
        <section>
          <h3>About</h3>
          <div class="row">
            <span>Get to know Open Media Explorer</span>
            <button class="btn" type="button" data-act="guided-tour">Guided tour</button>
          </div>
          <div class="row backup-row" data-settings-updates>
            <div>
              <label>Updates</label>
              <span class="description">Checks GitHub for a newer release of Open Media Explorer. Runs on demand, or automatically when the app opens if enabled below.</span>
              <progress id="setting-update-progress" max="1" value="0" style="width:100%; max-width:360px; margin-top:6px;" hidden></progress>
              <span class="description backup-status" data-update-status role="status" aria-live="polite"></span>
            </div>
            <div class="backup-actions">
              <button class="btn" type="button" data-act="check-updates">Check for updates</button>
              <button class="btn btn-primary" id="setting-update-install" type="button" hidden>Update</button>
              <button class="btn" id="setting-update-cancel" type="button" hidden>Cancel</button>
              <a class="btn" data-update-link href="https://github.com/aivrar/Open-Media-Explorer/releases/latest" target="_blank" rel="noreferrer" hidden>View release</a>
            </div>
          </div>
          <div class="row">
            <div>
              <label for="setting-check-updates-startup">Check for updates on open</label>
              <span class="description">Automatically check GitHub once when Open Media Explorer opens and show a topbar indicator when a newer release is available.</span>
            </div>
            <input id="setting-check-updates-startup" class="switch" type="checkbox" role="switch" data-field="checkUpdatesOnStartup" />
          </div>
          <div style="font-size: 13px; color: var(--text-dim); line-height: 1.55;">
            <p style="margin: 0 0 8px;"><strong style="color: var(--text);">World Media</strong> v${VERSION} \u2014 A unified player for free, open media.</p>
            <p style="margin: 0 0 8px;">Built with sincere thanks to the open archives and directories whose data this app surfaces:</p>
            <ul style="margin: 0 0 8px 18px; padding: 0; color: var(--text-dim);">
              ${SOURCES.map((source) => `<li>${source.displayName} \u2014 ${source.description}</li>`).join('')}
            </ul>
            <p style="margin: 0;">No accounts. No telemetry. No API keys. App and third-party license notices are available in About and the packaged localhost runtime.</p>
          </div>
        </section>`,
  };
  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-description">
      <div class="modal-header">
        <div><h2 id="settings-title">Settings</h2><span id="settings-description" class="sr-only">World Media preferences, capture storage, and recording tools.</span></div>
        <button class="icon-btn" type="button" data-act="close" aria-label="Close Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="settings-tablist" role="tablist" aria-label="Settings sections">
        ${SETTINGS_TABS.map(({ id, label }, index) => `
          <button id="settings-tab-btn-${id}" class="settings-tab" type="button" role="tab" data-settings-tab="${id}"
            aria-selected="${index === 0}" aria-controls="settings-panel-${id}" tabindex="${index === 0 ? 0 : -1}">${label}${id === 'about'
              ? '<span class="settings-tab-dot" data-settings-update-dot aria-hidden="true" hidden></span>' : ''}</button>`).join('')}
      </div>
      <div class="modal-body">
        ${SETTINGS_TABS.map(({ id, sections }, index) => `
          <div class="settings-panel" id="settings-panel-${id}" role="tabpanel" tabindex="0" data-settings-panel="${id}"
            aria-labelledby="settings-tab-btn-${id}"${index === 0 ? '' : ' hidden'}>
            ${sections.map(key => cards[key]).join('')}
          </div>`).join('')}
      </div>
    </div>
  `;

  const modalBody = root.querySelector('.modal-body');
  const tabButtons = [...root.querySelectorAll('[data-settings-tab]')];
  const panels = root.querySelectorAll('[data-settings-panel]');
  let updatesRefreshing = true;
  let focusUpdatesPending = false;
  let focusUpdatesTarget = null;
  function cancelUpdateFocus(event) {
    if (focusUpdatesPending && event.target !== focusUpdatesTarget) focusUpdatesPending = false;
  }
  document.addEventListener('focusin', cancelUpdateFocus, true);
  document.addEventListener('pointerdown', cancelUpdateFocus, true);
  document.addEventListener('click', cancelUpdateFocus, true);

  function selectTab(tabId, { focus = false, remember = true, focusUpdates = false } = {}) {
    const activeTab = SETTINGS_TABS.some(tab => tab.id === tabId) ? tabId : 'appearance';
    focusUpdatesPending = false;
    const activeBtn = tabButtons.find(btn => btn.dataset.settingsTab === activeTab);
    for (const btn of tabButtons) {
      btn.setAttribute('aria-selected', String(btn === activeBtn));
      btn.setAttribute('tabindex', btn === activeBtn ? '0' : '-1');
    }
    for (const panel of panels) panel.hidden = panel.dataset.settingsPanel !== activeTab;
    modalBody.scrollTop = 0;
    if (remember) lastSettingsTab = activeTab;
    if (focus) activeBtn.focus();
    activeBtn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (focusUpdates && activeTab === 'about') {
      focusUpdatesTarget = focusUpdatesSection(root);
      focusUpdatesPending = updatesRefreshing && focusUpdatesTarget === checkUpdates;
    }
  }
  root._selectTab = selectTab;
  for (const btn of tabButtons) {
    btn.addEventListener('click', () => selectTab(btn.dataset.settingsTab));
  }
  root.querySelector('.settings-tablist').addEventListener('keydown', event => {
    const index = tabButtons.indexOf(event.target);
    if (index < 0) return;
    const count = tabButtons.length;
    let next;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % count; break;
      case 'ArrowLeft': next = (index + count - 1) % count; break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    selectTab(tabButtons[next].dataset.settingsTab, { focus: true });
  });

  const updateDot = root.querySelector('[data-settings-update-dot]');
  function syncUpdateDot(entry) {
    updateDot.hidden = !hasAvailableUpdate(entry);
    updateDot.parentElement.setAttribute('aria-label', updateDot.hidden ? 'About' : 'About, update available');
  }
  syncUpdateDot(getCachedUpdateCheck());
  const unsubscribeUpdateDot = subscribeUpdateStatus(syncUpdateDot);

  // Initialize current values
  const themeSel = root.querySelector('select[data-field="theme"]');
  themeSel.value = state.settings.theme;
  themeSel.addEventListener('change', () => saveSettings({ theme: themeSel.value }));

  const modeSel = root.querySelector('select[data-field="defaultMode"]');
  modeSel.value = state.settings.defaultMode;
  modeSel.addEventListener('change', () => saveSettings({ defaultMode: modeSel.value }));

  const libraryCardSizeSel = root.querySelector('select[data-field="libraryCardSize"]');
  libraryCardSizeSel.value = normalizeLibraryCardSize(state.settings.libraryCardSize);
  libraryCardSizeSel.addEventListener('change', () => saveSettings({ libraryCardSize: libraryCardSizeSel.value }));

  const hideMoveToggle = root.querySelector('input[data-field="hideFavoriteMoveButtons"]');
  hideMoveToggle.checked = state.settings.hideFavoriteMoveButtons === true;
  hideMoveToggle.addEventListener('change', () => saveSettings({ hideFavoriteMoveButtons: hideMoveToggle.checked }));

  const cardSizeSel = root.querySelector('select[data-field="tunerCardSize"]');
  cardSizeSel.value = normalizeTunerCardSize(state.settings.tunerCardSize);
  cardSizeSel.addEventListener('change', () => saveSettings({ tunerCardSize: cardSizeSel.value }));

  const tabToggles = root.querySelectorAll('input[data-show-tab]');
  const processorAbout = root.querySelector('[data-act="processor-about"]');
  function syncTabControls(settings) {
    for (const toggle of tabToggles) toggle.checked = isTabShown(toggle.dataset.showTab, settings);
    processorAbout.hidden = !isTabShown('about', settings);
  }
  syncTabControls(state.settings);
  for (const toggle of tabToggles) {
    if (toggle.disabled) continue;
    toggle.addEventListener('change', () => saveSettings({
      tabsShown: { ...getState().settings.tabsShown, [toggle.dataset.showTab]: toggle.checked },
    }));
  }
  const unsubscribeTabControls = subscribe('settings-change', syncTabControls);

  const tunerVisualizerToggle = root.querySelector('input[data-field="tunerVisualizerBackground"]');
  let unsubscribeTunerVisualizer = null;
  if (tunerVisualizerToggle) {
    tunerVisualizerToggle.checked = state.settings.tunerVisualizerBackground === true;
    // On again brings back its last level (tunerVisualizerLevel is kept).
    tunerVisualizerToggle.addEventListener('change', () => saveSettings({ tunerVisualizerBackground: tunerVisualizerToggle.checked }));
    // The Tuner's stepper turns it off at 0 and on from 0: the switch follows.
    unsubscribeTunerVisualizer = subscribe('settings-change', (settings) => {
      tunerVisualizerToggle.checked = settings.tunerVisualizerBackground === true;
    });
  }

  const meterToggle = root.querySelector('input[data-field="soundMeter"]');
  meterToggle.checked = state.settings.soundMeter !== false;
  meterToggle.addEventListener('change', () => saveSettings({ soundMeter: meterToggle.checked }));

  const bestSel = root.querySelector('select[data-field="bestStreamMode"]');
  bestSel.value = bestStreamMode(state.settings);
  bestSel.addEventListener('change', () => saveSettings({ bestStreamMode: bestStreamMode({ bestStreamMode: bestSel.value }) }));

  const browserFullscreen = root.querySelector('[data-field="browserVideoFullscreen"]');
  browserFullscreen?.addEventListener('change', () => saveSettings({ browserVideoFullscreen: browserFullscreen.value }));
  const skipButtons = root.querySelector('input[data-field="showSkipButtons"]');
  skipButtons?.addEventListener('change', () => saveSettings({ showSkipButtons: skipButtons.checked }));
  const videoFlipButton = root.querySelector('input[data-field="showVideoFlipButton"]');
  videoFlipButton?.addEventListener('change', () => saveSettings({ showVideoFlipButton: videoFlipButton.checked }));
  const keepAwakeToggle = root.querySelector('input[data-field="keepMonitorAwake"]');
  keepAwakeToggle?.addEventListener('change', () => saveSettings({ keepMonitorAwake: keepAwakeToggle.checked }));
  const sleepMonitorOffToggle = root.querySelector('input[data-field="sleepTimerTurnOffMonitor"]');
  sleepMonitorOffToggle?.addEventListener('change', () => saveSettings({ sleepTimerTurnOffMonitor: sleepMonitorOffToggle.checked }));
  const levellingSel = root.querySelector('[data-field="volumeLevelling"]');
  const preampSel = root.querySelector('[data-field="levellingPreamp"]');
  const preampRow = root.querySelector('[data-levelling-preamp]');
  const nightMode = root.querySelector('#night-mode');
  const nightSchedule = root.querySelector('#night-schedule');
  const nightStart = root.querySelector('#night-start');
  const nightEnd = root.querySelector('#night-end');
  nightMode.addEventListener('change', () => saveSettings(manualLoudness(getState().settings, nightMode.checked)));
  nightSchedule.addEventListener('change', () => saveSettings({
    loudnessScheduleEnabled: nightSchedule.checked, loudnessOverrideUntil: 0,
  }));
  for (const [input, field] of [[nightStart, 'loudnessScheduleStart'], [nightEnd, 'loudnessScheduleEnd']]) {
    input.addEventListener('change', () => saveSettings({ [field]: input.value, loudnessOverrideUntil: 0 }));
  }
  const unsubscribeNight = subscribe('loudness-change', (enabled) => { nightMode.checked = enabled; });
  function syncPlaybackControls(settings) {
    if (browserFullscreen) browserFullscreen.value = settings.browserVideoFullscreen;
    if (keepAwakeToggle) keepAwakeToggle.checked = settings.keepMonitorAwake !== false;
    if (skipButtons) skipButtons.checked = settings.showSkipButtons !== false;
    if (videoFlipButton) videoFlipButton.checked = settings.showVideoFlipButton !== false;
    if (sleepMonitorOffToggle) sleepMonitorOffToggle.checked = settings.sleepTimerTurnOffMonitor === true;
    nightMode.checked = loudnessStatus(settings).enabled;
    nightSchedule.checked = settings.loudnessScheduleEnabled;
    nightStart.value = settings.loudnessScheduleStart;
    nightEnd.value = settings.loudnessScheduleEnd;
    nightStart.disabled = nightEnd.disabled = !nightSchedule.checked;
    levellingSel.value = levellingMode(settings);
    preampSel.value = String(levellingPreamp(settings));
    preampRow.hidden = levellingSel.value === 'off';
  }
  syncPlaybackControls(state.settings);
  const unsubscribePlayback = subscribe('settings-change', syncPlaybackControls);
  levellingSel.addEventListener('change', () => saveSettings({ volumeLevelling: levellingSel.value }));
  preampSel.addEventListener('change', () => saveSettings({ levellingPreamp: Number(preampSel.value) }));

  bindProcessorUse(root, state.settings);

  const techToggle = root.querySelector('input[data-field="showTechnicalDetails"]');
  techToggle.checked = state.settings.showTechnicalDetails === true;
  techToggle.addEventListener('change', () => saveSettings({ showTechnicalDetails: techToggle.checked }));

  const explicitToggle = root.querySelector('input[data-field="showExplicitContent"]');
  explicitToggle.checked = state.settings.showExplicitContent === true;
  explicitToggle.addEventListener('change', () => setShowExplicitContent(explicitToggle.checked));

  const stopLockControls = bindComputerLockControls(root);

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

  for (const cb of root.querySelectorAll('input[data-source]')) {
    cb.checked = state.settings.enabledSources[cb.dataset.source] !== false;
    cb.addEventListener('change', () => setSourceEnabled(cb.dataset.source, cb.checked));
  }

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
  const stopPackControls = bindPackControls(root);
  const stopShaderPacks = bindShaderPackSettings(root, document);
  bindBackupControls({
    button: root.querySelector('[data-act="create-backup"]'),
    status: root.querySelector('[data-backup-status]'),
    openButton: root.querySelector('[data-act="backup-open-folder"]'),
    isDisposed: () => disposed,
  });
  bindStationImageControls({
    path: root.querySelector('[data-station-images-path]'),
    status: root.querySelector('[data-station-images-status]'),
    openButton: root.querySelector('[data-act="station-images-open"]'),
    refreshButton: root.querySelector('[data-act="station-images-refresh"]'),
    rule: root.querySelector('[data-station-images-rule]'),
    problems: root.querySelector('[data-station-images-problems]'),
    // "Matches no station" is only judged once the playlists are known.
    knownTitles: () => (playlistsLoaded()
      ? [...getState().favorites, ...getPlaylistItems()].map((item) => item?.title)
      : null),
    isDisposed: () => disposed,
  });
  refreshToolStatus();

  const startupToggle = root.querySelector('#setting-check-updates-startup');
  startupToggle.checked = state.settings.checkUpdatesOnStartup === true;
  startupToggle.addEventListener('change', () => saveSettings({ checkUpdatesOnStartup: startupToggle.checked }));
  const unsubscribeStartupToggle = subscribe('settings-change', (settings) => {
    startupToggle.checked = settings.checkUpdatesOnStartup === true;
  });
  const checkUpdates = root.querySelector('[data-act="check-updates"]');
  const updateCheck = bindUpdateCheck({
    initialCheck: getCachedUpdateCheck()?.result || null,
    onCheckError: clearCachedUpdateCheck,
    subscribeCheck: subscribeUpdateStatus,
    button: checkUpdates,
    status: root.querySelector('[data-update-status]'),
    link: root.querySelector('[data-update-link]'),
    installButton: root.querySelector('#setting-update-install'),
    cancelButton: root.querySelector('#setting-update-cancel'),
    progress: root.querySelector('#setting-update-progress'),
    getStatus: () => controlRequest('/api/v1/updates/status', { method: 'GET' }),
    startDownload: () => controlRequest('/api/v1/updates/download', { method: 'POST', body: {} }),
    cancelDownload: () => controlRequest('/api/v1/updates/cancel', { method: 'POST', body: {} }),
    flushProfile: flushProfileHandoff,
    applyUpdate: () => controlRequest('/api/v1/updates/apply', { method: 'POST', body: {} }),
    isDisposed: () => disposed,
  });
  void updateCheck.refresh().then(() => {
    updatesRefreshing = false;
    // Only follow a badge jump that left focus on the temporary Check button.
    const follow = focusUpdatesPending && !disposed && document.activeElement === focusUpdatesTarget;
    focusUpdatesPending = false;
    if (follow && canFocusSetting(root.querySelector('#settings-panel-about'))
      && (checkUpdates.disabled || canFocusSetting(root.querySelector('#setting-update-install')))) {
      focusUpdatesSection(root);
    }
  });

  bindClearCache({
    button: root.querySelector('[data-act="clear-cache"]'),
    status: root.querySelector('[data-clear-cache-status]'),
    confirmClear: () => confirm('Reset your saved profile? This removes favorites, stream address edits, preferences, equalizer and picture settings, Recently Played history, the song log, starred songs, and job history. My Playlists, downloaded media, and FFmpeg tools will be kept.'),
    clear: clearCache,
    onDone: () => close(),
    isDisposed: () => disposed,
  });

  const cacheSave = root.querySelector('[data-cache-save]');
  const cacheRefresh = root.querySelector('[data-cache-refresh]');
  const cacheAge = root.querySelector('[data-cache-age]');
  const cacheSize = root.querySelector('[data-cache-size]');
  const cacheStatus = root.querySelector('[data-cache-status]');
  const cachePurge = root.querySelector('[data-act="purge-cache"]');
  const cacheControls = [cacheSave, cacheRefresh, cacheAge, cacheSize].filter(Boolean);
  for (const ctrl of cacheControls) ctrl.disabled = true;
  let cacheReqSeq = 0;
  const formatMb = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  };
  const renderCacheStats = (stats, prefix = '') => {
    if (disposed || !stats) return;
    const policy = stats.policy || {};
    if (cacheSave && typeof policy.save_caches === 'boolean') cacheSave.checked = policy.save_caches;
    if (cacheRefresh && policy.catalog_refresh_hours != null) cacheRefresh.value = String(policy.catalog_refresh_hours);
    if (cacheRefresh && typeof policy.save_caches === 'boolean') cacheRefresh.disabled = !policy.save_caches;
    if (cacheAge && policy.max_age_days != null) cacheAge.value = String(policy.max_age_days);
    if (cacheSize && policy.max_size_mb != null) cacheSize.value = String(policy.max_size_mb);
    const summary = `${formatMb(stats.total_bytes)} cached (App & artwork: ${formatMb(stats.app_cache_bytes)} \u00b7 Browser: ${formatMb(stats.browser_cache_bytes)}).`;
    if (cacheStatus) cacheStatus.textContent = prefix ? `${prefix} ${summary}` : summary;
    precacheControl.syncSaveCachesState();
  };
  const refreshCacheStatus = async () => {
    const seq = ++cacheReqSeq;
    try {
      const data = await controlRequest('/api/v1/cache/status');
      if (disposed || seq !== cacheReqSeq) return;
      for (const ctrl of cacheControls) ctrl.disabled = false;
      renderCacheStats(data);
    } catch (_) {
      if (!disposed && seq === cacheReqSeq && cacheStatus) cacheStatus.textContent = 'Cache status unavailable.';
    }
  };
  const saveCachePolicyChange = async () => {
    const seq = ++cacheReqSeq;
    try {
      const res = await controlRequest('/api/v1/cache/policy', {
        method: 'POST',
        body: {
          save_caches: Boolean(cacheSave?.checked),
          catalog_refresh_hours: Number(cacheRefresh?.value ?? 6),
          max_age_days: Number(cacheAge?.value || 0),
          max_size_mb: Number(cacheSize?.value || 0),
        },
      });
      if (disposed || seq !== cacheReqSeq) return;
      if (!cacheSave?.checked) notifyArtPurged();
      const note = res?.removed_files > 0 ? `Pruned ${res.removed_files} files (${formatMb(res.freed_bytes)}).` : 'Policy saved.';
      renderCacheStats(res?.stats, note);
      void precacheControl.refresh();
    } catch (_) {
      if (!disposed && seq === cacheReqSeq && cacheStatus) cacheStatus.textContent = 'Could not update cache settings.';
    }
  };
  cacheSave?.addEventListener('change', saveCachePolicyChange);
  cacheRefresh?.addEventListener('change', saveCachePolicyChange);
  cacheAge?.addEventListener('change', saveCachePolicyChange);
  cacheSize?.addEventListener('change', saveCachePolicyChange);
  cachePurge?.addEventListener('click', async () => {
    if (!cachePurge || cachePurge.disabled) return;
    const seq = ++cacheReqSeq;
    cachePurge.disabled = true;
    try {
      await runCachePurge({
        status: cacheStatus,
        isCurrent: () => !disposed && seq === cacheReqSeq,
        onPurged(res) {
          notifyArtPurged();
          void precacheControl.refresh();
          renderCacheStats(res?.stats, `Purged ${res?.removed_files || 0} files (${formatMb(res?.freed_bytes || 0)}).`);
        },
      });
    } finally {
      if (!disposed) cachePurge.disabled = false;
    }
  });
  precacheControl = bindLibraryPrecache({
    startButton: root.querySelector('[data-act="precache-start"]'),
    cancelButton: root.querySelector('[data-act="precache-cancel"]'),
    progress: root.querySelector('[data-precache-progress]'),
    statusEl: root.querySelector('[data-precache-status]'),
    metaEl: root.querySelector('[data-precache-meta]'),
    ffmpegBadge: root.querySelector('[data-precache-ffmpeg-badge]'),
    ffmpegCheckEl: root.querySelector('[data-precache-ffmpeg-check]'),
    ffmpegLabelEl: root.querySelector('[data-precache-ffmpeg-label]'),
    mpvBadge: root.querySelector('[data-precache-mpv-badge]'),
    mpvCheckEl: root.querySelector('[data-precache-mpv-check]'),
    mpvLabelEl: root.querySelector('[data-precache-mpv-label]'),
    onMpvChange: () => mpvSection.refresh?.(),
    doneScanBadge: root.querySelector('[data-precache-done-scan]'),
    doneArtworkBadge: root.querySelector('[data-precache-done-artwork]'),
    doneWaveformsBadge: root.querySelector('[data-precache-done-waveforms]'),
    scanCheckEl: root.querySelector('[data-precache-scan-check]'),
    artworkCheckEl: root.querySelector('[data-precache-artwork-check]'),
    waveformsCheckEl: root.querySelector('[data-precache-waveforms-check]'),
    stepEl: root.querySelector('[data-precache-step]'),
    isSaveCachesEnabled: () => (cacheSave ? Boolean(cacheSave.checked) : true),
    getDestination: () => selectedDestination(),
    onFfmpegStatus: () => { if (!disposed) void refreshToolStatus(); },
    onFinished: () => { if (!disposed) void refreshCacheStatus(); },
    isDisposed: () => disposed,
  });
  if (lastToolStatus) precacheControl.setFfmpegStatus(lastToolStatus);
  void refreshCacheStatus();
  void precacheControl.refresh();

  const onKeyDown = (e) => {
    if (root.querySelector('.pack-dialog[open]')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll(
      'button, select, input, a[href], [tabindex]',
    )].filter(element => !element.disabled && element.tabIndex >= 0
      && !element.closest('[hidden]') && element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  function close() {
    if (disposed) return;
    disposed = true;
    stopPackControls();
    stopShaderPacks();
    unsubscribeStartupToggle();
    unsubscribeUpdateDot();
    updateCheck.destroy();
    precacheControl.destroy();
    window.clearTimeout(ffmpegTimer);
    mpvSection.destroy();
    unsubscribeTunerVisualizer?.();
    unsubscribeTabControls();
    unsubscribePlayback();
    unsubscribeNight();
    stopLockControls();
    const app = document.getElementById('app');
    if (app) app.inert = false;
    root.remove();
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('focusin', cancelUpdateFocus, true);
    document.removeEventListener('pointerdown', cancelUpdateFocus, true);
    document.removeEventListener('click', cancelUpdateFocus, true);
    restoreSettingsFocus(previousFocus);
  }
  bindTourReplay(root, close);
  root.querySelector('[data-act="close"]').addEventListener('click', close);
  let pressedInside = false;
  root.addEventListener('pointerdown', (e) => { pressedInside = e.target !== root; });
  root.addEventListener('mousedown', (e) => { pressedInside = e.target !== root; });
  root.addEventListener('click', (e) => {
    const fromInside = pressedInside;
    pressedInside = false;
    if (e.target === root && !fromInside) close();
  });
  document.addEventListener('keydown', onKeyDown);
  root._activate = () => {
    const app = document.getElementById('app');
    if (app) app.inert = true;
    const target = root.querySelector('[data-act="close"]');
    target?.focus();
  };

  return root;
}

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

export const UPDATE_CHECK_FAILED = 'Could not check for updates right now. Try again later.';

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
}) {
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
    const current = result?.current_version || VERSION;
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

/** The line under "Processor use". */
export const PROCESSOR_USE_HINT = 'Low keeps the app easy on the computer and is the default. Balanced and '
  + 'High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a '
  + 'graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. '
  + 'With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.';
/** Said in place of the limit's hint for a moment when a typed limit was
 *  out of range and corrected. */
export const PROCESSOR_LIMIT_RANGE_TEXT = `The limit is from ${PROCESSOR_LIMIT_MIN}% to ${PROCESSOR_LIMIT_MAX}%.`;
export const PROCESSOR_LIMIT_NOTE_MS = 5_000;
export const PROCESSOR_LIMIT_HINTS = Object.freeze({
  light: 'Used at Balanced and High. Low steers by smoothness only, as always.',
  balanced: 'The app steers the Visualizer to stay under this share; it is a target, not a hard cap.',
  high: 'The app steers the Visualizer to stay under this share; it is a target, not a hard cap. '
    + 'High can make the fans louder and the battery last less.',
});

/** Wire the Processor use choice and its limit. */
export function bindProcessorUse(root, settings, {
  save = saveSettings, openAbout = openProcessorAbout,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (handle) => clearTimeout(handle),
} = {}) {
  const levelSel = root.querySelector('select[data-field="processorUse"]');
  const limitInput = root.querySelector('input[data-field="processorLimit"]');
  const limitHint = root.querySelector('[data-processor-limit-hint]');
  // The range, said in the hint's place (the hint keeps its room, hidden,
  // so nothing below moves) for a moment after a typed value was corrected.
  const limitHints = root.querySelector('[data-processor-limit-hints]');
  const limitNote = root.querySelector('[data-processor-limit-note]');
  let noteTimer = null;
  const endNote = () => {
    if (noteTimer !== null) clearTimer(noteTimer);
    noteTimer = null;
    limitHints?.classList?.remove('is-noting');
    if (limitNote) limitNote.textContent = '';
  };
  const sayRange = () => {
    if (!limitNote) return;
    if (noteTimer !== null) clearTimer(noteTimer);
    limitHints?.classList?.add('is-noting');
    limitNote.textContent = PROCESSOR_LIMIT_RANGE_TEXT;
    noteTimer = setTimer(() => { noteTimer = null; endNote(); }, PROCESSOR_LIMIT_NOTE_MS);
  };
  if (!levelSel || !limitInput) return;
  let current = { processorUse: normalizeProcessorUse(settings?.processorUse),
    processorLimit: normalizeProcessorLimit(settings?.processorLimit) };
  const show = () => {
    const budget = processorBudget(current);
    levelSel.value = budget.level;
    limitInput.value = String(budget.limit);
    limitInput.disabled = !budget.readsUse;
    if (limitHint) limitHint.textContent = PROCESSOR_LIMIT_HINTS[budget.level];
  };
  show();
  levelSel.addEventListener('change', () => {
    // A new level starts at its own preset limit.
    current = { processorUse: normalizeProcessorUse(levelSel.value), processorLimit: null };
    endNote();
    save(current);
    show();
  });
  limitInput.addEventListener('change', () => {
    const typed = String(limitInput.value ?? '').trim() === '' ? Number.NaN : Number(limitInput.value);
    // Out of range: kept to the range, and the range is said.
    if (Number.isFinite(typed) && (typed < PROCESSOR_LIMIT_MIN || typed > PROCESSOR_LIMIT_MAX)) sayRange();
    else endNote();
    current = { ...current, processorLimit: normalizeProcessorLimit(limitInput.value) };
    save({ processorLimit: current.processorLimit });
    show();
  });
  root.querySelector('[data-act="processor-about"]')?.addEventListener('click', (event) => {
    event.preventDefault();
    openAbout(root);
  });
}

/** Close Settings and show the About tab's "Processor use" section. */
export function openProcessorAbout(root) {
  if (!isTabShown('about', getState().settings)) return;
  (root.closest?.('[data-settings-modal]') || root).querySelector?.('[data-act="close"]')?.click();
  document.querySelector('.mode-btn[data-mode="about"]')?.click();
  showProcessorSection();
}

function revealProcessorSection(section) {
  section?.scrollIntoView?.({ block: 'start' });
  section?.focus?.({ preventScroll: true });
}

/** The About tab's code loads on first open, so its section may arrive a
 *  moment after the click: wait for it (briefly) and show it then. */
function showProcessorSection() {
  const section = document.getElementById('about-processor-use');
  if (section) {
    revealProcessorSection(section);
    return;
  }
  const viewHost = document.getElementById('view-host');
  if (!viewHost || typeof MutationObserver !== 'function') return;
  let timer = 0;
  const observer = new MutationObserver(() => {
    const mounted = document.getElementById('about-processor-use');
    if (!mounted) return;
    done();
    revealProcessorSection(mounted);
  });
  function done() {
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(viewHost, { childList: true, subtree: true });
  timer = setTimeout(done, 3000);
}

function canFocusSetting(node) {
  if (typeof node?.focus !== 'function' || node.isConnected === false || node.disabled || node.closest?.('[hidden]')) return false;
  const view = node.ownerDocument?.defaultView;
  const win = typeof view?.getComputedStyle === 'function' ? view : globalThis;
  for (let current = node; current; current = current.parentElement) {
    if (current.hidden) return false;
    const style = win.getComputedStyle?.(current);
    if (style?.display === 'none' || style?.visibility === 'hidden') return false;
    if (current === node.ownerDocument?.body) break;
  }
  return true;
}

export function restoreSettingsFocus(previousFocus) {
  (canFocusSetting(previousFocus) ? previousFocus : document.getElementById('settings-btn'))?.focus();
}

function focusUpdatesSection(root) {
  root.querySelector('[data-settings-updates]')?.scrollIntoView?.({ block: 'center' });
  for (const selector of [
    '#setting-update-install', '[data-act="check-updates"]', '#setting-update-cancel',
    '[data-update-link]', '#setting-check-updates-startup', '[data-act="close"]',
  ]) {
    const target = root.querySelector(selector);
    if (canFocusSetting(target)) {
      target.focus({ preventScroll: true });
      return target;
    }
  }
  return null;
}

export function openSettings(options = {}) {
  const host = document.getElementById('modal-host') || document.body;
  const existing = host.querySelector?.('[data-settings-modal]');
  const modal = existing || buildModal();
  if (!existing) {
    host.appendChild(modal);
    modal._activate?.();
  }
  if (options.focusUpdates === true) {
    if (modal._selectTab) modal._selectTab('about', { remember: false, focusUpdates: true });
    else focusUpdatesSection(modal);
  } else if (options.tab) {
    modal._selectTab(options.tab, { focus: true });
  } else if (!existing) {
    modal._selectTab(lastSettingsTab);
  } else {
    modal.querySelector?.('[data-act="close"]')?.focus();
  }
}
