import { syncPlayerDrawer } from './player-drawer.js';
/** Player-bar download/record controls and backend job synchronization. */

import { getCaptureJobs, isDefinitiveRejection } from './capture-client.js';
import { mpvLoadIsLive, subscribeMpvPlayback } from './mpv-playback.js';
import { getBrowserState, isBrowserPlayingAudio, subscribeBrowserState } from './browser-client.js';
import { getItemForDownload } from './player.js';
import { isComputerItem, safeExternalUrl } from './item-model.js';
import { startItemDownload, cancelDownload, openDownloadsFolder } from './download-client.js';
import {
  startItemRecording, stopRecording, cancelRecordingPreparation, recordingEqSnapshot,
} from './recording-client.js';
import {
  FFMPEG_APPROX_SIZE, FFMPEG_PROVIDER, FFMPEG_VERSION_FAMILY,
  cancelFfmpegInstall, getFfmpegStatus, getRuntimeStatus, installFfmpegAndResume,
  waitForFfmpeg,
} from './ffmpeg-client.js';
import { resolveMediaAction } from './media-capabilities.js';
import { mountRecordingPopover } from './recording-popover.js';
import { activeRecordings, captureJobMatches, deriveCaptureView, isEqCurveActive, RECORDING_LIMIT } from './capture-view.js';
import { currentComputerPin, effectiveItemEq } from './eq-computer-pins.js';
import { isEqCurveBypassed, loadEqState } from './eq-store.js';
import { emit, getState, isFavorite, subscribe } from './state.js';
import { isContentAllowed } from './content-rating.js';

const ACTIVE_JOB_STATES = new Set(['queued', 'preparing', 'running', 'stopping', 'finalizing']);

// Recorder switched off in Settings: the Record button's hover text says
// where to switch it on (the gear at the top of the window).
export const RECORDER_OFF_HINT = 'Recorder is off. To record, turn on '
  + 'Recorder in Settings (the gear at the top), under Capture & storage.';
const RECORDER_OFF_REASON = 'Turn on Recorder in Settings (the gear at the top) to record live media.';

function byId(id) { return document.getElementById(id); }

// The bar re-renders on every poll, focus and player event. Writing the same
// text or attribute again still queues DOM mutations (and wakes the player
// bar's fit observer), so every write below only happens on a real change.
function setText(node, value) {
  const next = value == null ? '' : String(value);
  if (node && node.textContent !== next) node.textContent = next;
}

function setAttr(node, name, value) {
  if (!node) return;
  if (value == null) {
    if (node.getAttribute(name) != null) node.removeAttribute(name);
    return;
  }
  const next = String(value);
  if (node.getAttribute(name) !== next) node.setAttribute(name, next);
}

function setProp(node, key, value) {
  if (node && node[key] !== value) node[key] = value;
}

function setData(node, key, value) {
  const next = value == null ? '' : String(value);
  if (node && node.dataset[key] !== next) node.dataset[key] = next;
}

function setCssVar(node, name, value) {
  const style = node?.style;
  if (!style) return;
  if (typeof style.setProperty === 'function') {
    if (style.getPropertyValue?.(name) !== value) style.setProperty(name, value);
  } else if (style[name] !== value) {
    style[name] = value;
  }
}

function clearCssVar(node, name) {
  const style = node?.style;
  if (!style) return;
  if (typeof style.removeProperty === 'function') {
    if (style.getPropertyValue?.(name)) style.removeProperty(name);
  } else if (name in style) {
    delete style[name];
  }
}

function installConfirmation(destination) {
  const location = destination === 'portable'
    ? 'the tools folder next to World Media'
    : 'your LocalAppData WorldMediaWindows tools folder';
  return `Recording requires FFmpeg. Install ${FFMPEG_VERSION_FAMILY} from ${FFMPEG_PROVIDER}?\n\n`
    + `Download size: ${FFMPEG_APPROX_SIZE}.\nDestination: ${location}.\n`
    + 'The GPL build, SHA-256 digest, license, and recording capabilities are verified before activation.';
}

async function waitForPreparation(promise, signal) {
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

export function initCaptureUi({
  fetchImpl = fetch, confirmImpl = null, suspendedDelayMs = 1200,
} = {}) {
  const elements = {
    primary: byId('player-capture'), label: byId('player-capture-label'),
    secondary: byId('player-capture-secondary'), status: byId('player-capture-status'),
    statusText: byId('player-capture-status-text'), progress: byId('player-capture-progress'),
    progressBar: byId('player-capture-progress-bar'), eq: byId('player-eq'),
    eqState: byId('player-eq-state'), bar: byId('player-bar'), app: byId('app'),
    announcement: byId('player-capture-announcement'), hint: byId('player-capture-hint'),
  };
  if (Object.values(elements).some((element) => !element)) return null;
  const eqQuick = byId('player-eq-quick');

  let jobs = [];
  let recordingLimit = RECORDING_LIMIT;
  let toolState = null;
  let pendingDownload = null;
  let actionError = null;
  let timer = 0;
  let busy = false;
  let installWait = null;
  let installation = null;
  const starts = new Map();
  const cancelledStarts = new Map();
  const recordingErrors = new Map();
  const pendingControls = new Set();
  const controlErrors = new Map();
  const recordingsPanel = mountRecordingPopover(elements.app, controlRecording);
  let toolStatusRequest = null;
  let stopped = false;
  let ignoredJobIds = new Set();
  const jobContentRatings = new Map();
  let refreshVersion = 0;
  let observedItemId = currentItem()?.id || '';
  // Play of this item failed before any playable stream: nothing is being
  // checked any more, and there is nothing to record. Cleared when the next
  // Play of an item starts.
  let unplayableItemId = '';
  let observedDelivery = null;
  let lastAnnouncementKey = '';
  let eqEngineStatus = { state: 'idle', reason: '' };
  let eqPreview = null;
  let eqSuspendedTimer = 0;
  let eqSuspendedConfirmed = false;
  let eqSuspendedKind = '';
  let recorderEnabled = getState().settings.recordingEnabled !== false;
  const askConfirmation = confirmImpl || ((message) => globalThis.confirm?.(message));
  const unsubscribers = [];

  function currentItem() { return getState().currentItem; }

  function captureTarget(item, stream = getState().currentStream) {
    if (!item) return item;
    const target = {
      ...item, delivery: item.delivery || 'unknown',
      ...(stream ? {
        stream_url: stream.url, stream_kind: stream.kind,
        capture_headers: stream.headers, require_https: stream.requireHttps === true,
        _extra: { ...item._extra, needsResolve: false },
      } : {}),
    };
    const declaredAction = resolveMediaAction(target);
    if (observedDelivery === 'on-demand') target.delivery = 'on-demand';
    if (observedDelivery === 'live' && target.delivery !== 'on-demand') target.delivery = 'live';
    const capability = resolveMediaAction(target);
    // Keep the release's recording eligibility when new evidence says live.
    if (capability.startsWith('record-') && !declaredAction.startsWith('record-')) {
      return { target, capability: declaredAction === 'checking' ? 'checking' : 'unavailable' };
    }
    return { target, capability };
  }

  function mediaAction(item) {
    return captureTarget(getItemForDownload(item))?.capability || 'unavailable';
  }

  function effectiveUiCurve() {
    const item = currentItem();
    const key = item?.id || '';
    if (eqPreview?.itemId === key) return eqPreview.curve;
    return effectiveItemEq(loadEqState(), item, item ? isFavorite(item.id) : false);
  }

  function clearEqSuspendedTimer() {
    if (eqSuspendedTimer) {
      window.clearTimeout(eqSuspendedTimer);
      eqSuspendedTimer = 0;
    }
  }

  function resetEqSuspendedState() {
    clearEqSuspendedTimer();
    eqSuspendedConfirmed = false;
    eqSuspendedKind = '';
  }

  function syncEqSuspended(kind) {
    if (!kind) {
      resetEqSuspendedState();
      return false;
    }
    if (kind !== eqSuspendedKind) {
      clearEqSuspendedTimer();
      eqSuspendedConfirmed = false;
      eqSuspendedKind = kind;
    }
    if (eqSuspendedConfirmed) return true;
    const delay = Number.isFinite(suspendedDelayMs) ? Math.max(0, suspendedDelayMs) : 1200;
    if (delay === 0) {
      eqSuspendedConfirmed = true;
      return true;
    }
    if (!eqSuspendedTimer && !stopped) {
      eqSuspendedTimer = window.setTimeout(() => {
        eqSuspendedTimer = 0;
        if (stopped) return;
        eqSuspendedConfirmed = true;
        renderEq();
      }, delay);
    }
    return false;
  }

  function renderEq() {
    const item = currentItem();
    const nativePlaying = getState().isPlaying === true;
    const mpv = mpvLoadIsLive();
    const browserPlaying = !mpv && !item && isBrowserPlayingAudio();
    const browserState = browserPlaying ? getBrowserState() : null;
    const curve = effectiveUiCurve();
    // A flat curve reads Flat even if its stored Bypass flag is still on.
    const bypassed = isEqCurveBypassed(curve);
    const engineHardBlocked = !mpv && Boolean(item) && !browserPlaying
      && ['unavailable', 'error'].includes(eqEngineStatus.state);
    const rawNativeSuspended = !mpv && Boolean(item) && !browserPlaying
      && eqEngineStatus.state === 'suspended' && nativePlaying;
    const rawBrowserSuspended = Boolean(
      browserPlaying && !bypassed && isEqCurveActive(curve) && browserState?.eq_status === 'suspended',
    );
    const suspendedKind = rawNativeSuspended ? 'native' : (rawBrowserSuspended ? 'browser' : '');
    const suspendedConfirmed = syncEqSuspended(suspendedKind);
    const nativeSuspended = rawNativeSuspended && suspendedConfirmed;
    const browserSuspended = rawBrowserSuspended && suspendedConfirmed;
    const engineBlocked = engineHardBlocked || nativeSuspended;
    const browserDirect = Boolean(
      browserPlaying && !bypassed && isEqCurveActive(curve) && browserState?.eq_status === 'direct',
    );
    const direct = browserDirect || (mpv && isEqCurveActive(curve));
    const active = !mpv && !engineBlocked && !browserDirect && !browserSuspended && isEqCurveActive(curve);
    setProp(elements.eq, 'disabled', false);
    elements.eq.classList.toggle('is-active', active);
    elements.eq.classList.toggle('is-unavailable', engineBlocked || browserSuspended);
    setData(elements.eq, 'engineState', browserSuspended
      ? 'suspended'
      : (mpv || browserDirect ? 'direct' : (eqEngineStatus.state || 'idle')));
    setAttr(elements.eq, 'aria-pressed', active ? 'true' : 'false');
    setText(elements.eqState, engineBlocked
      ? (eqEngineStatus.state === 'suspended' ? 'Suspended' : 'Unavailable')
      : browserSuspended
        ? 'Suspended'
        : direct
          ? 'Direct'
          : (bypassed ? 'Bypassed' : (active ? 'Active' : 'Flat')));
    const directReason = browserState?.eq_reason === 'drm'
      ? 'This site uses protected (DRM) media, so the browser EQ cannot filter it. EQ still works on YouTube, SomaFM, and all Library/Tuner/Computer streams.'
      : 'This site plays a stream that blocks browser EQ filtering (no CORS). EQ still works on YouTube, SomaFM, and all Library/Tuner/Computer streams.';
    const title = mpv
      ? 'MPV plays local video audio directly through its native engine. EQ applies to music, streams and built-in HTML5 playback.'
      : engineBlocked
        ? `Equalizer unavailable. ${eqEngineStatus.reason || 'Audio processing could not start.'}`
        : browserSuspended
          ? 'Browser audio equalizer is paused by browser autoplay policy. Click inside the page to resume.'
          : browserDirect
            ? `Equalizer bypassed by site. ${directReason}`
            : `Equalizer ${bypassed ? 'bypassed' : (active ? 'active' : 'flat')}`;
    const pin = isComputerItem(item) && currentComputerPin(item, loadEqState());
    const description = pin ? title + ' - ' + pin.preset.name + ' (' + pin.label + ')' : title;
    setProp(elements.eq, 'title', description + ' (right-click to toggle on/off)');
    setAttr(elements.eq, 'aria-label', description);
    if (eqQuick) {
      setProp(eqQuick, 'disabled', Boolean(elements.eq.disabled));
      eqQuick.classList.toggle('is-active', active);
      eqQuick.classList.toggle('is-unavailable', engineBlocked || browserSuspended);
    }
  }

  // A poll may discover the job before its POST returns. Show and count
  // each start once, including registrations that have no server ID yet.
  function jobsForView() {
    if (!starts.size) return jobs;
    const active = activeRecordings(jobs);
    const pending = [...starts.values()]
      .filter(({ mediaId }) => !mediaId || !active.some((job) => job.media_id === mediaId))
      .map(({ item, kind, cancelled, startedAt }) => ({
        id: 'pending:' + item.id, item_id: item.id, title: item.title, kind,
        state: cancelled ? 'stopping' : 'preparing', pending: true,
        elapsed_seconds: (performance.now() - startedAt) / 1000,
      }));
    return [...pending, ...jobs];
  }

  function viewForCurrent(visibleJobs = jobsForView()) {
    const item = currentItem();
    let capability = mediaAction(item);
    const unplayable = Boolean(item?.id && item.id === unplayableItemId);
    if (capability === 'checking' && unplayable) {
      capability = 'unavailable';
    }
    const finite = observedDelivery === 'on-demand';
    const downloadPart = getItemForDownload(item)?.download_part || '';
    const starting = starts.has(item?.id);
    const downloading = pendingDownload?.itemId === item?.id && pendingDownload?.part === downloadPart;
    let view = deriveCaptureView({
      item, capability, jobs: visibleJobs, toolState, recordingLimit,
      transient: installation ? 'installing' : (starting || downloading ? 'checking' : null),
      ignoredJobIds, finite, unplayable, downloadPart,
    });
    const relevantActive = jobs.some(
      (job) => captureJobMatches(job, item?.id, downloadPart) && ACTIVE_JOB_STATES.has(job.state),
    );
    if (!recorderEnabled && capability.startsWith('record-') && !relevantActive) {
      // A standing hint: on the button's hover and description only.
      view = {
        state: 'unavailable', label: 'Recorder off', action: '', disabled: true,
        disabledReason: RECORDER_OFF_REASON,
        status: RECORDER_OFF_HINT, notice: '', tone: 'muted',
        progress: null, indeterminate: false, jobId: '',
        secondaryAction: null, secondaryLabel: '',
      };
    }
    const controlError = controlErrors.get(view.jobId);
    if (controlError) return { ...view, status: controlError, notice: controlError, tone: 'danger' };
    const error = recordingErrors.get(item?.id) || actionError;
    if (error?.itemId === (item?.id || '') && error.downloadPart === downloadPart
        && !relevantActive && !starting && !installation && (!capability.startsWith('record-')
          || (recorderEnabled && activeRecordings(visibleJobs).length < recordingLimit))) {
      if (error.playbackChanged) {
        return { ...view, status: error.message, notice: error.message, tone: 'muted' };
      }
      const labels = {
        'open-folder': 'Retry folder', stop: 'Retry stop', cancel: 'Retry cancel',
        'cancel-install': 'Retry cancel', retry: 'Retry',
      };
      view = {
        state: 'failed', label: labels[error.retryAction] || 'Retry',
        action: error.retryAction || 'retry', disabled: false,
        disabledReason: '', status: error.message, notice: error.message, tone: 'danger',
        progress: null, indeterminate: false, jobId: error.jobId || '',
        secondaryAction: null, secondaryLabel: '',
      };
    }
    return view;
  }

  function syncStatusOverflow() {
    if (elements.status.hidden || !elements.statusText.textContent) {
      if (elements.status.classList.contains('is-overflowing')) {
        elements.status.classList.remove('is-overflowing');
      }
      clearCssVar(elements.status, '--overflow-px');
      clearCssVar(elements.status, '--overflow-duration');
      return;
    }
    const visibleWidth = elements.status.clientWidth > 0
      ? elements.status.clientWidth
      : (elements.statusText.clientWidth || 0);
    const contentWidth = elements.statusText.scrollWidth || 0;
    const overflow = visibleWidth > 0 ? Math.ceil(contentWidth - visibleWidth) : 0;
    if (overflow > 2) {
      const travel = overflow + 14;
      const duration = Math.min(24, Math.max(6, Math.round((travel / 35) * 10) / 10));
      setCssVar(elements.status, '--overflow-px', `${travel}px`);
      setCssVar(elements.status, '--overflow-duration', `${duration}s`);
      if (!elements.status.classList.contains('is-overflowing')) {
        elements.status.classList.add('is-overflowing');
      }
    } else {
      if (elements.status.classList.contains('is-overflowing')) {
        elements.status.classList.remove('is-overflowing');
      }
      clearCssVar(elements.status, '--overflow-px');
      clearCssVar(elements.status, '--overflow-duration');
    }
  }

  function render() {
    const visibleJobs = jobsForView();
    const view = viewForCurrent(visibleJobs);
    recordingsPanel?.update(activeRecordings(visibleJobs), pendingControls, controlErrors);
    const hasActiveCapture = visibleJobs.some(
      (job) => job.kind !== 'ffmpeg-install' && ACTIVE_JOB_STATES.has(job.state),
    );
    const browserActive = Boolean(
      elements.bar.classList.contains('is-browser-playing') || getBrowserState().playing_audio === true,
    );
    const captureOnly = !currentItem() && !browserActive && hasActiveCapture;
    elements.bar.classList.toggle('is-capture-only', captureOnly);
    elements.app.classList.toggle('has-capture-only', captureOnly);
    if (captureOnly && !elements.bar.classList.contains('is-collapsed')) {
      setProp(elements.bar, 'hidden', false);
    }
    syncPlayerDrawer(elements.app, elements.bar);
    elements.bar.classList.toggle('was-capture-only', captureOnly);
    setData(elements.primary, 'state', view.state);
    setData(elements.primary, 'action', view.action || '');
    const isLocalComputer = Boolean(currentItem() && isComputerItem(currentItem()));
    const isRecorderOff = !recorderEnabled && view.label === 'Recorder off';
    const hidePrimary = !captureOnly && (
      (isLocalComputer && view.state === 'unavailable' && !hasActiveCapture)
      || (view.state === 'unavailable' && !isRecorderOff && !view.notice && !hasActiveCapture)
    );
    setProp(elements.primary, 'hidden', hidePrimary);
    const controlling = pendingControls.has(view.jobId);
    const primaryBusy = busy && !['record', 'recordings', 'stop'].includes(view.action);
    const inactive = controlling || primaryBusy || view.disabled || !view.action;
    // A state that only has a hint (Recorder off, not playing, unavailable,
    // checking) stays focusable and in the tab order, so a keyboard user can
    // reach its hover text and description: aria-disabled only, and a press
    // does nothing (see the click handler). Other inactive states (a press
    // being handled, a capture step under way) use the disabled attribute.
    const hintOnly = inactive && !busy && Boolean(view.status) && !view.notice;
    setProp(elements.primary, 'disabled', inactive && !hintOnly);
    setText(elements.label, view.label);
    const reason = view.disabledReason || view.label;
    setProp(elements.primary, 'title', view.status || reason);
    setAttr(
      elements.primary, 'aria-label', view.disabledReason ? `${view.label}. ${view.disabledReason}` : view.label,
    );
    setAttr(elements.primary, 'aria-disabled', inactive ? 'true' : 'false');
    setAttr(elements.primary, 'aria-haspopup', view.action === 'recordings' ? 'dialog' : null);
    setAttr(elements.primary, 'aria-controls', view.action === 'recordings' ? 'recordings-panel' : null);

    setProp(elements.secondary, 'hidden', !view.secondaryAction);
    setData(elements.secondary, 'action', view.secondaryAction || '');
    setText(elements.secondary, view.secondaryLabel || '');
    setProp(elements.secondary, 'title', view.secondaryLabel || '');
    setAttr(elements.secondary, 'aria-label', view.secondaryLabel || 'Secondary capture action');
    setProp(elements.secondary, 'disabled', controlling || (busy && view.secondaryAction !== 'cancel-install'));

    // The full sentence is the button's description (aria-describedby); the
    // bar shows only a notice (progress, a result or an error) beside it.
    // Hover on the status element is always that full sentence. The visible
    // line may be shorter (a finished capture says "Saved - ...").
    setText(elements.hint, view.status);
    const notice = view.notice ?? view.status;
    const full = view.status || notice;
    setProp(elements.status, 'hidden', !notice);
    setData(elements.status, 'tone', view.tone);
    setProp(elements.status, 'title', full);
    setProp(elements.statusText, 'title', full);
    setText(elements.statusText, notice);
    syncStatusOverflow();
    // Accessible name stays the full sentence when the visible line is
    // shorter. The element is not a live region; the polite announcement
    // already speaks `status`. aria-label covers reading the status itself.
    setAttr(elements.status, 'aria-label', !elements.status.hidden && full !== notice ? full : null);
    const showProgress = view.indeterminate || Number.isFinite(view.progress);
    setProp(elements.progress, 'hidden', !showProgress);
    elements.progress.classList.toggle('is-indeterminate', view.indeterminate);
    if (Number.isFinite(view.progress)) {
      const percent = Math.round(view.progress * 100);
      setProp(elements.progress, 'value', percent);
      setAttr(elements.progress, 'value', String(percent));
      setAttr(elements.progress, 'aria-valuenow', String(percent));
      setAttr(elements.progress, 'aria-valuetext', `${percent}%`);
      if (elements.progressBar.style.width !== `${percent}%`) elements.progressBar.style.width = `${percent}%`;
    } else {
      setAttr(elements.progress, 'value', null);
      setAttr(elements.progress, 'aria-valuenow', null);
      setAttr(elements.progress, 'aria-valuetext', view.indeterminate ? 'In progress' : '');
      if (elements.progressBar.style.width !== '36%') elements.progressBar.style.width = '36%';
    }
    // The visual progressbar can update frequently, but the polite live region
    // announces only state transitions. Screen readers can inspect the
    // progressbar value on demand without hearing download/recording chatter.
    // A hint is part of the key, so a changed hint ("Live media can be
    // recorded." to "Recording is available once this item plays.", the
    // state and job staying the same) is announced once. A notice is not:
    // its time and size change on every refresh.
    const announcementKey = `${view.state}:${view.jobId}:${
      view.notice ? 'notice' : (view.status ? `hint:${view.status}` : 'empty')}`;
    if (view.status && announcementKey !== lastAnnouncementKey) {
      elements.announcement.textContent = view.status;
      lastAnnouncementKey = announcementKey;
    } else if (!view.status) {
      setText(elements.announcement, '');
      lastAnnouncementKey = '';
    }
    renderEq();
  }

  // Only this bar starts captures, and every capture action, Play, tab change
  // and window focus refreshes at once. With nothing running there is nothing
  // to watch, so the background check backs off instead of polling every 3 s.
  function nextPollDelay(active) {
    if (active || starts.size) return document.visibilityState === 'hidden' ? 5000 : 750;
    if (busy || cancelledStarts.size) return 3000;
    return 15000;
  }

  function schedule(delay) {
    window.clearTimeout(timer);
    if (!stopped) timer = window.setTimeout(refresh, delay);
  }

  function loadToolStatus() {
    if (!toolStatusRequest) {
      toolStatusRequest = getFfmpegStatus({ fetchImpl, signal: AbortSignal.timeout(8000) }).finally(() => {
        toolStatusRequest = null;
      });
    }
    return toolStatusRequest;
  }

  async function finishRecording(job) {
    if (job.state === 'running') return stopRecording(job.id, { fetchImpl });
    try {
      return await cancelRecordingPreparation(job.id, { fetchImpl });
    } catch (error) {
      // The encoder reached running between the last poll and Cancel.
      if (error.code !== 'INVALID_JOB_STATE') throw error;
      return stopRecording(job.id, { fetchImpl });
    }
  }

  async function refresh() {
    if (stopped) return;
    window.clearTimeout(timer);
    const version = ++refreshVersion;
    try {
      const item = currentItem();
      const needsTool = recorderEnabled && toolState == null
        && mediaAction(item).startsWith('record-');
      if (needsTool || toolState === 'installing') {
        void loadToolStatus().then((status) => {
          if (stopped) return;
          toolState = status.state;
          render();
        }).catch(() => {});
      }
      const data = await getCaptureJobs({ fetchImpl });
      if (stopped || version !== refreshVersion) return;
      jobs = data?.jobs || [];
      if (Number.isInteger(data?.recording_limit) && data.recording_limit > 0) recordingLimit = data.recording_limit;
      const presentIds = new Set(jobs.map((job) => job.id));
      ignoredJobIds = new Set([...ignoredJobIds].filter((id) => presentIds.has(id)));
      for (const jobId of jobContentRatings.keys()) {
        if (!presentIds.has(jobId)) jobContentRatings.delete(jobId);
      }
      if (actionError && !actionError.playbackChanged
          && jobs.some((job) => captureJobMatches(job, actionError.itemId, actionError.downloadPart))) actionError = null;
      for (const job of activeRecordings(jobs)) recordingErrors.delete(job.item_id);
      for (const id of controlErrors.keys()) {
        if (!jobs.some((job) => job.id === id && ['queued', 'preparing', 'running'].includes(job.state))) {
          controlErrors.delete(id);
        }
      }
      for (const [mediaId, expires] of cancelledStarts) {
        const job = jobs.find((candidate) => candidate.media_id === mediaId && candidate.kind.startsWith('record-'));
        if (job || expires <= performance.now()) cancelledStarts.delete(mediaId);
        if (job) void controlRecording(job.id);
      }
      render();
      const active = jobs.some((job) => ACTIVE_JOB_STATES.has(job.state)) || toolState === 'installing';
      schedule(nextPollDelay(active));
    } catch (_error) {
      if (stopped || version !== refreshVersion) return;
      render();
      schedule(document.visibilityState === 'hidden' ? 8000 : 3000);
    }
  }

  function rememberJob(job, item = null) {
    if (!job?.id) return;
    const existing = jobs.find((candidate) => candidate.id === job.id);
    // A poll can see a newer state before the original POST reply arrives.
    if (!existing || (existing.updated_at ?? 0) <= (job.updated_at ?? 0)) {
      jobs = [job, ...jobs.filter((candidate) => candidate.id !== job.id)];
    }
    if (item?.content_rating) jobContentRatings.set(job.id, item.content_rating);
  }

  async function controlRecording(id) {
    if (id.startsWith('pending:')) {
      abortStarts(({ item }) => item.id === id.slice('pending:'.length));
      render();
      return;
    }
    const job = jobs.find((candidate) => candidate.id === id);
    if (!job || pendingControls.has(id)) return;
    if (!['queued', 'preparing', 'running'].includes(job.state)) return;
    pendingControls.add(id);
    controlErrors.delete(id);
    render();
    try {
      rememberJob(await finishRecording(job));
    } catch (error) {
      controlErrors.set(id, error.message || 'Could not stop recording. Please try again.');
    } finally {
      pendingControls.delete(id);
      if (!stopped) { render(); refresh(); }
    }
  }

  // Installation is shared. Changing stations never cancels a different
  // item's registration or replaces its wait for the tool.
  async function ensureRecorder(status) {
    if (status.state === 'ready') return;
    if (!installation) {
      installWait = new AbortController();
      const options = { fetchImpl, signal: installWait.signal };
      installation = (async () => {
        if (status.state === 'installing') return waitForFfmpeg(options);
        const runtime = await getRuntimeStatus(options);
        options.signal.throwIfAborted();
        const destination = runtime.portable_writable ? 'portable' : 'LocalAppData';
        if (!askConfirmation(installConfirmation(destination))) {
          throw new Error('Recording needs FFmpeg. Install it from Settings to continue.');
        }
        return installFfmpegAndResume(destination, null, options);
      })().finally(() => {
        installWait = null;
        installation = null;
      });
      render();
    }
    const installed = await installation;
    toolState = installed.state;
    if (installed.state !== 'ready') {
      throw new Error(installed.actionable_reason || installed.error?.message || 'FFmpeg installation did not complete.');
    }
  }

  async function startNewCapture() {
    const item = currentItem();
    if (!item) return;
    if (!isContentAllowed(item, getState().settings) || item.__contentHidden === true) {
      throw new Error('This item is hidden by the explicit-content setting.');
    }
    const stream = getState().currentStream;
    const downloadItem = getItemForDownload(item);
    const { target, capability } = captureTarget(downloadItem, stream);
    actionError = null;
    if (capability === 'download') {
      pendingDownload = { itemId: item.id, part: downloadItem.download_part || '' };
      render();
      const job = await startItemDownload(downloadItem, { fetchImpl });
      if (!isContentAllowed(item, getState().settings)) {
        if (job?.id) await cancelDownload(job.id, { fetchImpl }).catch(() => {});
        throw new DOMException('The pending download was cancelled by the content setting.', 'AbortError');
      }
      rememberJob(job, item);
      return;
    }
    if (!capability.startsWith('record-') || !target.stream_url) throw new Error('Capture is unavailable for this item.');
    if (!recorderEnabled) throw new Error('Recorder is turned off in Settings.');
    const approved = { ...target, capture_headers: { ...target.capture_headers } };
    const approvedAddress = safeExternalUrl(approved.stream_url);
    const listedAddress = safeExternalUrl(item.stream_url);
    const eqCurve = recordingEqSnapshot(effectiveUiCurve());
    const quality = getState().settings.recordingQuality;
    const controller = new AbortController();
    const revalidate = () => {
      controller.signal.throwIfAborted();
      const latest = currentItem();
      if (stopped || !recorderEnabled || !isContentAllowed(approved, getState().settings)
          || (latest?.id === item.id && latest.__contentHidden === true)) {
        throw new DOMException('The pending recording was cancelled.', 'AbortError');
      }
      // A different selection does not change the approved stream.
      if (latest?.id !== item.id) return;
      // While the same station reconnects, its replacement may still be resolving.
      const sameSource = safeExternalUrl(latest.stream_url) === listedAddress;
      const currentStream = getState().currentStream || (sameSource ? stream : null);
      const candidate = captureTarget(getItemForDownload(latest), currentStream)?.target;
      // A recordable legacy radio or TV item with unknown delivery is treated as live.
      if (safeExternalUrl(candidate?.stream_url) !== approvedAddress || candidate?.delivery === 'on-demand') {
        const error = new Error('Playback changed. Recording cancelled.');
        error.code = 'RECORDING_PLAYBACK_CHANGED';
        throw error;
      }
    };
    const attempt = { item: approved, kind: capability, controller, revalidate, startedAt: performance.now() };
    starts.set(item.id, attempt);
    recordingErrors.delete(item.id);
    render();
    try {
      const status = await waitForPreparation(loadToolStatus(), controller.signal);
      revalidate();
      toolState = status.state;
      await waitForPreparation(ensureRecorder(status), controller.signal);
      revalidate();
      const job = await startItemRecording(approved, quality, {
        fetchImpl, eqCurve, signal: controller.signal,
        revalidate(mediaId) {
          revalidate();
          attempt.mediaId = mediaId;
        },
      });
      rememberJob(job, approved);
      if (attempt.cancelled && job?.id) await controlRecording(job.id);
    } catch (error) {
      if (attempt.cancelled && attempt.mediaId && !isDefinitiveRejection(error)) {
        // A lost POST reply can still create a job. Match the exact relay
        // registration on the next polls so an alias cannot stop another job.
        cancelledStarts.set(attempt.mediaId, performance.now() + 60000);
      }
      if (!attempt.cancelled) throw error;
    } finally {
      starts.delete(item.id);
    }
  }

  function checkPendingStream(itemId) {
    const attempt = starts.get(itemId);
    if (!attempt || attempt.mediaId) return;
    try { attempt.revalidate(); } catch (error) { attempt.controller.abort(error); }
  }

  function abortStarts(blocked) {
    for (const attempt of starts.values()) {
      if (!blocked(attempt)) continue;
      attempt.cancelled = true;
      // A submitted request may already own a job. Keep the reply so it
      // can be stopped by ID, even if policy changed during the POST.
      if (!attempt.mediaId) attempt.controller.abort();
    }
  }

  async function perform(action) {
    if (!action || stopped) return;
    const view = viewForCurrent();
    if (action === 'recordings') return recordingsPanel?.show(elements.primary);
    if (action === 'stop' || (action === 'cancel' && jobs.some(
      (job) => job.id === view.jobId && job.kind.startsWith('record-'),
    ))) return controlRecording(view.jobId);

    const itemId = currentItem()?.id || '';
    const downloadPart = getItemForDownload(currentItem())?.download_part || '';
    const starting = ['record', 'download', 'retry', 'again'].includes(action);
    const recording = starting && mediaAction(currentItem()).startsWith('record-');
    if (recording && starts.has(itemId)) return;
    if (!recording && busy && action !== 'cancel-install') return;
    if (!recording) busy = true;
    try {
      if (starting) {
        if (view.jobId) ignoredJobIds.add(view.jobId);
        await startNewCapture();
      } else if (action === 'cancel') {
        render();
        rememberJob(await cancelDownload(view.jobId, { fetchImpl }));
      } else if (action === 'cancel-install') {
        installWait?.abort();
        const status = await cancelFfmpegInstall({ fetchImpl });
        toolState = status.state;
        actionError = null;
      } else if (action === 'open-folder') {
        render();
        await openDownloadsFolder({ fetchImpl });
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        const failure = {
          itemId, downloadPart, playbackChanged: error?.code === 'RECORDING_PLAYBACK_CHANGED',
          message: error?.code === 'DUPLICATE_ACTIVE_JOB'
            ? 'This stream is already recording. Open Recordings in the top bar to stop it.'
            : error?.message || 'Capture could not start.',
          retryAction: starting ? 'retry' : action, jobId: view.jobId,
        };
        if (recording) recordingErrors.set(itemId, failure);
        else actionError = failure;
      }
    } finally {
      if (!recording) {
        pendingDownload = null;
        busy = false;
      }
      if (!stopped) { render(); refresh(); }
    }
  }

  const onPrimaryClick = () => {
    // Inactive but focusable (aria-disabled only): a click, Enter or Space does nothing.
    if (elements.primary.disabled || elements.primary.getAttribute('aria-disabled') === 'true') return;
    perform(elements.primary.dataset.action);
  };
  const onSecondaryClick = () => {
    if (!elements.secondary.hidden && !elements.secondary.disabled) perform(elements.secondary.dataset.action);
  };
  const onEqClick = () => {
    const item = currentItem();
    emit('eq-user-gesture', { item });
    emit('eq-open', { item });
  };
  elements.primary.addEventListener('click', onPrimaryClick);
  elements.secondary.addEventListener('click', onSecondaryClick);
  elements.eq.addEventListener('click', onEqClick);
  unsubscribers.push(subscribe('content-policy-change', ({ current, currentItem: changedItem } = {}) => {
    if (current === true) return;
    abortStarts(({ item }) => !isContentAllowed(item, false));
    const blockedItem = !isContentAllowed(changedItem, false) ? changedItem?.id : null;
    const blockedJobs = jobs.filter((job) => (
      ACTIVE_JOB_STATES.has(job.state)
      && (jobContentRatings.get(job.id) === 'explicit' || (blockedItem && job.item_id === blockedItem))
    ));
    render();
    if (!blockedJobs.length) return;
    Promise.allSettled(blockedJobs.map((job) => {
      if (job.kind?.startsWith('record-')) {
        return controlRecording(job.id);
      }
      return cancelDownload(job.id, { fetchImpl });
    })).finally(() => {
      if (!stopped) refresh();
    });
    render();
  }));
  unsubscribers.push(subscribe('media-unplayable', ({ itemId = '' } = {}) => {
    if (!itemId || itemId !== currentItem()?.id) return;
    unplayableItemId = itemId;
    render();
  }));
  unsubscribers.push(subscribe('media-timeline', ({ itemId, delivery }) => {
    if (itemId !== currentItem()?.id || delivery === observedDelivery) return;
    observedDelivery = delivery;
    checkPendingStream(itemId);
    render();
  }));
  unsubscribers.push(subscribe('current-item', (nextItem) => {
    const nextItemId = nextItem?.id || '';
    observedDelivery = null;
    actionError = null;
    // Every Play announces its item again: check afresh.
    unplayableItemId = '';
    checkPendingStream(nextItemId);
    if (nextItemId !== observedItemId) {
      observedItemId = nextItemId;
      eqPreview = null;
      resetEqSuspendedState();
    }
    render();
    refresh();
  }));
  unsubscribers.push(subscribe('mode-change', () => { render(); refresh(); }));
  unsubscribers.push(subscribe('settings-change', (settings) => {
    const next = settings?.recordingEnabled !== false;
    if (next === recorderEnabled) return;
    recorderEnabled = next;
    if (!recorderEnabled) {
      abortStarts(({ mediaId }) => !mediaId);
      installWait?.abort();
      recordingErrors.clear();
      actionError = null;
    }
    render();
  }));
  unsubscribers.push(subscribe('favorites-change', () => { eqPreview = null; renderEq(); }));
  unsubscribers.push(subscribe('eq-preview', (value) => {
    if (value?.itemId === (currentItem()?.id || '') && value.curve) eqPreview = value;
    renderEq();
  }));
  unsubscribers.push(subscribe('eq-change', (value) => {
    if (!value?.itemId || value.itemId === (currentItem()?.id || '')) eqPreview = null;
    renderEq();
  }));
  unsubscribers.push(subscribe('eq-engine-change', (status) => {
    eqEngineStatus = status || { state: 'error', reason: 'Audio processing state was lost.' };
    renderEq();
  }));
  let lastMpvActive = mpvLoadIsLive();
  unsubscribers.push(subscribeMpvPlayback(() => {
    if (lastMpvActive === mpvLoadIsLive()) return;
    lastMpvActive = mpvLoadIsLive();
    renderEq();
  }));
  unsubscribers.push(subscribe('playing-change', () => renderEq()));
  unsubscribers.push(subscribeBrowserState((next, prev) => {
    if (next.playing_audio !== prev?.playing_audio || next.muted !== prev?.muted) {
      render();
    } else if (
      next.eq_status !== prev?.eq_status
      || next.eq_reason !== prev?.eq_reason
    ) {
      renderEq();
    }
  }));
  const onFocus = () => refresh();
  const onResize = () => syncStatusOverflow();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  const host = typeof window?.addEventListener === 'function' ? window : globalThis;
  host.addEventListener?.('focus', onFocus);
  host.addEventListener?.('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);
  elements.primary.dataset.captureUiMounted = 'true';
  render();
  refresh();

  return {
    refresh,
    destroy() {
      stopped = true;
      delete elements.primary.dataset.captureUiMounted;
      refreshVersion++;
      recordingsPanel?.destroy();
      abortStarts(({ mediaId }) => !mediaId);
      installWait?.abort();
      window.clearTimeout(timer);
      clearEqSuspendedTimer();
      for (const unsubscribe of unsubscribers) unsubscribe();
      elements.primary.removeEventListener('click', onPrimaryClick);
      elements.secondary.removeEventListener('click', onSecondaryClick);
      elements.eq.removeEventListener('click', onEqClick);
      host.removeEventListener?.('focus', onFocus);
      host.removeEventListener?.('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
