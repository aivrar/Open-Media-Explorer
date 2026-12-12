/** Player-bar download/record controls and backend job synchronization. */

import { listCaptureJobs } from './capture-client.js';
import { mpvLoadIsLive, subscribeMpvPlayback } from './mpv-playback.js';
import { getBrowserState, isBrowserPlayingAudio, subscribeBrowserState } from './browser-client.js';
import { getItemForDownload } from './player.js';
import { isComputerItem, safeExternalUrl } from './item-model.js';
import { startItemDownload, cancelDownload, openDownloadsFolder } from './download-client.js';
import {
  startItemRecording, stopRecording, cancelRecordingPreparation,
} from './recording-client.js';
import {
  FFMPEG_APPROX_SIZE, FFMPEG_PROVIDER, FFMPEG_VERSION_FAMILY,
  cancelFfmpegInstall, getFfmpegStatus, getRuntimeStatus, installFfmpegAndResume,
  waitForFfmpeg,
} from './ffmpeg-client.js';
import { resolveMediaAction } from './media-capabilities.js';
import { captureJobMatches, deriveCaptureView, isEqCurveActive } from './capture-view.js';
import { getEffectiveEq, isEqCurveBypassed, loadEqState } from './eq-store.js';
import { emit, getState, isFavorite, subscribe } from './state.js';
import { isContentAllowed } from './content-rating.js';

const ACTIVE_JOB_STATES = new Set(['queued', 'preparing', 'running', 'stopping', 'finalizing']);

// Recorder switched off in Settings: the Record button's hover text says
// where to switch it on (the gear at the top of the window).
export const RECORDER_OFF_HINT = 'Recorder is off, so playback has priority. To record, turn on '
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
  let toolState = null;
  let transient = null;
  let pendingDownload = null;
  let actionError = null;
  let timer = 0;
  let busy = false;
  let installWait = null;
  let recordingWait = null;
  let toolStatusRequest = null;
  let stopped = false;
  let ignoredJobIds = new Set();
  const jobContentRatings = new Map();
  let refreshVersion = 0;
  let actionGeneration = 0;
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
  let recorderShutdown = null;
  const recorderAutoStopAttempted = new Set();
  let recorderInstallCancelAttempted = false;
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
    return getEffectiveEq(loadEqState(), key, item ? isFavorite(item.id) : false);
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
    setProp(elements.eq, 'title', title);
    setAttr(elements.eq, 'aria-label', title);
    if (eqQuick) {
      setProp(eqQuick, 'disabled', Boolean(elements.eq.disabled));
      eqQuick.classList.toggle('is-active', active);
      eqQuick.classList.toggle('is-unavailable', engineBlocked || browserSuspended);
    }
  }

  function viewForCurrent() {
    const item = currentItem();
    let capability = mediaAction(item);
    const unplayable = Boolean(item?.id && item.id === unplayableItemId);
    if (capability === 'checking' && unplayable) {
      capability = 'unavailable';
    }
    const finite = observedDelivery === 'on-demand';
    const downloadPart = getItemForDownload(item)?.download_part || '';
    const showTransient = !pendingDownload
      || (pendingDownload.itemId === item?.id && pendingDownload.part === downloadPart);
    let view = deriveCaptureView({
      item, capability, jobs, toolState, transient: showTransient ? transient : null,
      ignoredJobIds, finite, unplayable, downloadPart,
    });
    const activeRecording = jobs.some(
      (job) => job.kind?.startsWith('record-') && ACTIVE_JOB_STATES.has(job.state),
    );
    const relevantActive = jobs.some(
      (job) => captureJobMatches(job, item?.id, downloadPart) && ACTIVE_JOB_STATES.has(job.state),
    );
    if (!recorderEnabled && capability.startsWith('record-') && !activeRecording) {
      // A standing hint: on the button's hover and description only.
      view = {
        state: 'unavailable', label: 'Recorder off', action: '', disabled: true,
        disabledReason: RECORDER_OFF_REASON,
        status: RECORDER_OFF_HINT, notice: '', tone: 'muted',
        progress: null, indeterminate: false, jobId: '',
        secondaryAction: null, secondaryLabel: '',
      };
    }
    if (actionError?.itemId === (item?.id || '') && actionError.downloadPart === downloadPart
        && !activeRecording && !relevantActive) {
      if (actionError.playbackChanged) {
        return { ...view, status: actionError.message, notice: actionError.message, tone: 'muted' };
      }
      const labels = {
        'open-folder': 'Retry folder', stop: 'Retry stop', cancel: 'Retry cancel',
        'cancel-install': 'Retry cancel', retry: 'Retry',
      };
      view = {
        state: 'failed', label: labels[actionError.retryAction] || 'Retry',
        action: actionError.retryAction || 'retry', disabled: false,
        disabledReason: '', status: actionError.message, notice: actionError.message, tone: 'danger',
        progress: null, indeterminate: false, jobId: actionError.jobId || '',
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
    const view = viewForCurrent();
    const hasActiveCapture = jobs.some(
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
      elements.app.classList.add('has-player');
    }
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
    const inactive = busy || view.disabled || !view.action;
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

    setProp(elements.secondary, 'hidden', !view.secondaryAction);
    setData(elements.secondary, 'action', view.secondaryAction || '');
    setText(elements.secondary, view.secondaryLabel || '');
    setProp(elements.secondary, 'title', view.secondaryLabel || '');
    setAttr(elements.secondary, 'aria-label', view.secondaryLabel || 'Secondary capture action');
    setProp(elements.secondary, 'disabled', busy && view.secondaryAction !== 'cancel-install');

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
    if (active) return document.visibilityState === 'hidden' ? 5000 : 750;
    if (busy || transient || pendingDownload || recorderShutdown) return 3000;
    return 15000;
  }

  function schedule(delay) {
    window.clearTimeout(timer);
    if (!stopped) timer = window.setTimeout(refresh, delay);
  }

  function loadToolStatus() {
    if (!toolStatusRequest) {
      toolStatusRequest = getFfmpegStatus({ fetchImpl }).finally(() => {
        toolStatusRequest = null;
      });
    }
    return toolStatusRequest;
  }

  function stopRecorderWork() {
    if (recorderShutdown || recorderEnabled || stopped) return recorderShutdown;
    const operations = jobs.flatMap((job) => {
      if (!job.kind?.startsWith('record-')) return [];
      if (recorderAutoStopAttempted.has(job.id)) return [];
      if (job.state === 'running') {
        recorderAutoStopAttempted.add(job.id);
        return [stopRecording(job.id, { fetchImpl })];
      }
      if (['queued', 'preparing'].includes(job.state)) {
        recorderAutoStopAttempted.add(job.id);
        return [cancelRecordingPreparation(job.id, { fetchImpl })];
      }
      return [];
    });
    if (toolState === 'installing' && !recorderInstallCancelAttempted) {
      recorderInstallCancelAttempted = true;
      operations.push(cancelFfmpegInstall({ fetchImpl }));
    }
    if (!operations.length) return null;
    recorderShutdown = Promise.allSettled(operations).finally(() => {
      recorderShutdown = null;
      if (!stopped) refresh();
    });
    return recorderShutdown;
  }

  async function refresh() {
    window.clearTimeout(timer);
    const version = ++refreshVersion;
    try {
      const item = currentItem();
      const needsTool = recorderEnabled && toolState == null
        && mediaAction(item).startsWith('record-');
      const requests = [listCaptureJobs({ fetchImpl })];
      if (needsTool || toolState === 'installing') requests.push(loadToolStatus());
      const values = await Promise.all(requests);
      if (stopped || version !== refreshVersion) return;
      jobs = values[0];
      if (values[1]) toolState = values[1].state;
      const presentIds = new Set(jobs.map((job) => job.id));
      ignoredJobIds = new Set([...ignoredJobIds].filter((id) => presentIds.has(id)));
      for (const jobId of recorderAutoStopAttempted) {
        if (!presentIds.has(jobId)) recorderAutoStopAttempted.delete(jobId);
      }
      for (const jobId of jobContentRatings.keys()) {
        if (!presentIds.has(jobId)) jobContentRatings.delete(jobId);
      }
      if (actionError && !actionError.playbackChanged
          && jobs.some((job) => captureJobMatches(job, actionError.itemId, actionError.downloadPart))) actionError = null;
      stopRecorderWork();
      render();
      const active = jobs.some((job) => ACTIVE_JOB_STATES.has(job.state)) || toolState === 'installing';
      schedule(nextPollDelay(active));
    } catch (_error) {
      if (stopped || version !== refreshVersion) return;
      render();
      schedule(document.visibilityState === 'hidden' ? 8000 : 3000);
    }
  }

  function rememberStarted(job, item = null) {
    if (job?.id) {
      jobs = [job, ...jobs.filter((candidate) => candidate.id !== job.id)];
      if (item?.content_rating) jobContentRatings.set(job.id, item.content_rating);
    }
    transient = null;
    actionError = null;
    render();
    refresh();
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
      transient = 'checking';
      render();
      const job = await startItemDownload(downloadItem, { fetchImpl });
      if (!isContentAllowed(item, getState().settings)) {
        if (job?.id) await cancelDownload(job.id, { fetchImpl }).catch(() => {});
        throw new DOMException('The pending download was cancelled by the content setting.', 'AbortError');
      }
      rememberStarted(job, item);
      return;
    }
    if (!capability.startsWith('record-') || !target.stream_url) throw new Error('Capture is unavailable for this item.');
    if (!recorderEnabled) throw new Error('Recorder is turned off in Settings.');
    const approved = { ...target, capture_headers: { ...target.capture_headers } };
    const approvedAddress = safeExternalUrl(approved.stream_url);
    const listedAddress = safeExternalUrl(item.stream_url);
    const attempt = ++actionGeneration;
    transient = 'checking';
    render();
    const status = await loadToolStatus();
    toolState = status.state;
    const revalidate = () => {
      const latest = currentItem();
      if (attempt !== actionGeneration || stopped || !recorderEnabled || latest?.__contentHidden === true
          || !isContentAllowed(item, getState().settings)
          || (latest && !isContentAllowed(latest, getState().settings))) {
        throw new DOMException('The pending recording was cancelled.', 'AbortError');
      }
      // While the same station reconnects, its replacement may still be resolving.
      const sameSource = latest?.id === item.id && safeExternalUrl(latest.stream_url) === listedAddress;
      const currentStream = getState().currentStream || (sameSource ? stream : null);
      const candidate = captureTarget(getItemForDownload(latest), currentStream)?.target;
      // A recordable legacy radio or TV item with unknown delivery is treated as live.
      if (safeExternalUrl(candidate?.stream_url) !== approvedAddress || candidate?.delivery === 'on-demand') {
        const error = new Error('Playback changed. Recording cancelled.');
        error.code = 'RECORDING_PLAYBACK_CHANGED';
        throw error;
      }
    };
    const begin = async () => {
      revalidate();
      // Include the equalizer curve the listener hears, including unsaved previews.
      const eqCurve = effectiveUiCurve();
      const controller = new AbortController();
      recordingWait = { controller, revalidate };
      try {
        const job = await startItemRecording(approved, getState().settings.recordingQuality, {
          fetchImpl, eqCurve, signal: controller.signal,
          revalidate() {
            revalidate();
            recordingWait = null;
          },
        });
        if (attempt !== actionGeneration || !isContentAllowed(item, getState().settings)) {
          if (job?.id) await cancelRecordingPreparation(job.id, { fetchImpl }).catch(() => {});
          throw new DOMException('The pending recording was cancelled by the content setting.', 'AbortError');
        }
        rememberStarted(job, item);
      } finally {
        recordingWait = null;
      }
    };
    if (status.state === 'ready') {
      await begin();
      return;
    }
    if (status.state === 'installing') {
      transient = 'installing';
      render();
      installWait = new AbortController();
      const installed = await waitForFfmpeg({ fetchImpl, signal: installWait.signal });
      toolState = installed.state;
      installWait = null;
      if (installed.state === 'ready') await begin();
      else throw new Error(installed.actionable_reason || installed.error?.message || 'FFmpeg installation did not complete.');
      return;
    }
    const runtime = await getRuntimeStatus({ fetchImpl });
    const destination = runtime.portable_writable ? 'portable' : 'LocalAppData';
    if (!askConfirmation(installConfirmation(destination))) {
      throw new Error('Recording needs FFmpeg. Install it from Settings to continue.');
    }
    transient = 'installing';
    render();
    installWait = new AbortController();
    const installed = await installFfmpegAndResume(
      destination, begin, { fetchImpl, signal: installWait.signal },
    );
    installWait = null;
    toolState = installed.state;
    if (installed.state !== 'ready') {
      throw new Error(installed.actionable_reason || installed.error?.message || 'FFmpeg installation did not complete.');
    }
  }

  async function perform(action) {
    if (!action || (busy && action !== 'cancel-install')) return;
    const actionItemId = currentItem()?.id || '';
    const actionDownloadPart = getItemForDownload(currentItem())?.download_part || '';
    busy = true;
    render();
    try {
      const view = viewForCurrent();
      if (action === 'download' || action === 'record') {
        await startNewCapture();
      } else if (action === 'stop') {
        rememberStarted(await stopRecording(view.jobId, { fetchImpl }));
      } else if (action === 'cancel') {
        const job = jobs.find((candidate) => candidate.id === view.jobId);
        const updated = job?.kind?.startsWith('record-')
          ? await cancelRecordingPreparation(view.jobId, { fetchImpl })
          : await cancelDownload(view.jobId, { fetchImpl });
        rememberStarted(updated);
      } else if (action === 'cancel-install') {
        actionGeneration++;
        installWait?.abort();
        installWait = null;
        const status = await cancelFfmpegInstall({ fetchImpl });
        toolState = status.state;
        transient = null;
        actionError = null;
      } else if (action === 'open-folder') {
        await openDownloadsFolder({ fetchImpl });
      } else if (action === 'retry' || action === 'again') {
        if (view.jobId) ignoredJobIds.add(view.jobId);
        transient = null;
        actionError = null;
        await startNewCapture();
      }
    } catch (error) {
      transient = null;
      if (error?.name !== 'AbortError') {
        const retryAction = ['open-folder', 'stop', 'cancel', 'cancel-install'].includes(action)
          ? action
          : 'retry';
        const playbackChanged = error?.code === 'RECORDING_PLAYBACK_CHANGED';
        actionError = {
          itemId: playbackChanged ? currentItem()?.id || '' : actionItemId,
          downloadPart: playbackChanged
            ? getItemForDownload(currentItem())?.download_part || ''
            : actionDownloadPart,
          playbackChanged,
          message: error?.message || 'Capture could not start.',
          retryAction,
          jobId: viewForCurrent().jobId,
        };
      }
    } finally {
      pendingDownload = null;
      busy = false;
      render();
      refresh();
    }
  }

  elements.primary.addEventListener('click', () => {
    // Inactive but focusable (aria-disabled only): a click, Enter or Space does nothing.
    if (elements.primary.disabled || elements.primary.getAttribute('aria-disabled') === 'true') return;
    perform(elements.primary.dataset.action);
  });
  elements.secondary.addEventListener('click', () => perform(elements.secondary.dataset.action));
  elements.eq.addEventListener('click', () => {
    const item = currentItem();
    emit('eq-user-gesture', { item });
    emit('eq-open', { item });
  });
  unsubscribers.push(subscribe('content-policy-change', ({ current, currentItem: changedItem } = {}) => {
    if (current === true) return;
    const hasTrackedExplicitJob = jobs.some((job) => (
      ACTIVE_JOB_STATES.has(job.state) && jobContentRatings.get(job.id) === 'explicit'
    ));
    const changedItemIsExplicit = Boolean(changedItem?.id)
      && !isContentAllowed(changedItem, false);
    if (!changedItemIsExplicit && !hasTrackedExplicitJob) return;
    actionGeneration++;
    recordingWait?.controller.abort();
    installWait?.abort();
    installWait = null;
    transient = null;
    actionError = null;
    const blockedJobs = jobs.filter((job) => (
      ACTIVE_JOB_STATES.has(job.state)
      && (jobContentRatings.get(job.id) === 'explicit' || job.item_id === changedItem?.id)
    ));
    Promise.allSettled(blockedJobs.map((job) => {
      if (job.kind?.startsWith('record-')) {
        if (job.state === 'running') return stopRecording(job.id, { fetchImpl });
        if (['queued', 'preparing'].includes(job.state)) {
          return cancelRecordingPreparation(job.id, { fetchImpl });
        }
        return Promise.resolve(job);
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
    render();
  }));
  unsubscribers.push(subscribe('current-item', (nextItem) => {
    const nextItemId = nextItem?.id || '';
    observedDelivery = null;
    actionError = null;
    // Every Play announces its item again: check afresh.
    unplayableItemId = '';
    if (nextItemId !== observedItemId) {
      if (recordingWait) {
        try { recordingWait.revalidate(); } catch (error) { recordingWait.controller.abort(error); }
      }
      installWait?.abort();
      installWait = null;
      transient = null;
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
      actionGeneration++;
      recordingWait?.controller.abort();
      installWait?.abort();
      installWait = null;
      transient = null;
      actionError = null;
      stopRecorderWork();
    } else {
      recorderAutoStopAttempted.clear();
      recorderInstallCancelAttempted = false;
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
      actionGeneration++;
      recordingWait?.controller.abort();
      installWait?.abort();
      window.clearTimeout(timer);
      clearEqSuspendedTimer();
      for (const unsubscribe of unsubscribers) unsubscribe();
      host.removeEventListener?.('focus', onFocus);
      host.removeEventListener?.('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
