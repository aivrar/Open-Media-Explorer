import { computerBookKey } from '../lib/computer-catalog.js';
import {
  bookPlaybackOptions, bookResumeIndex, computerOpenMessage, reportMissingComputerFile,
  reportOfflineComputerFolder, runWithComputerScope,
} from '../lib/computer-play.js';

function rectOverlap(a, b) {
  return a && b && Math.max(a.left, b.left) < Math.min(a.right, b.right)
    && Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom);
}

export function createPlayFeedbackController({
  doc, win, signal, root, topBar, toolbar, notes, results, folders, folderButton,
  element, button, openFolders, refreshAvailability, getSnapshot, play, offline, collection, groupByKey,
}) {
  let playAttempt = 0;
  let offlineMessageTimer;
  let playErrorLiveTimer;
  let playErrorDisconnected = false;
  let rejectionTimer;
  let rejectedNodes = [];
  const playError = element('div', 'computer-play-error');
  playError.hidden = true;
  const playErrorText = element('span', 'computer-play-error-text');
  const playErrorLive = element('span', 'sr-only');
  playErrorLive.setAttribute('role', 'status');
  playErrorLive.setAttribute('aria-live', 'polite');
  playErrorLive.setAttribute('aria-atomic', 'true');
  const openFoldersBtn = button('Open Folders', () => {
    openFolders();
    const enabled = selector => [...(folders.querySelectorAll?.(selector) || [])].find(el => !el.disabled && !el.hidden);
    const focusTarget = enabled('.computer-folder-locate') || enabled('.computer-folders-close') || folders;
    focusTarget.focus();
    clearOfflineMessage();
    void refreshAvailability();
  }, 'btn computer-play-error-action');
  openFoldersBtn.hidden = true;
  openFoldersBtn.setAttribute('aria-controls', folders.id);
  const dismissAlert = button('\u00d7', clearOfflineMessage, 'btn computer-play-error-close');
  dismissAlert.setAttribute('aria-label', 'Dismiss alert');
  dismissAlert.title = 'Dismiss';
  playError.append(playErrorText, openFoldersBtn, dismissAlert);

  root.addEventListener('focusin', syncPlayErrorPlacement, { signal });
  root.addEventListener('focusout', syncPlayErrorPlacement, { signal });
  root.addEventListener('scroll', syncPlayErrorPlacement, { capture: true, passive: true, signal });
  win?.addEventListener?.('resize', syncPlayErrorPlacement, { signal });
  const playErrorObserver = win?.ResizeObserver && new win.ResizeObserver(syncPlayErrorPlacement);

  function clearRejectionFlash() {
    clearTimeout(rejectionTimer);
    rejectionTimer = undefined;
    for (const node of rejectedNodes) node.classList.remove('is-play-rejected');
    rejectedNodes = [];
  }

  function syncPlayErrorAction() {
    openFoldersBtn.hidden = playError.hidden || !playErrorDisconnected || !folders.hidden || !getSnapshot().folders.length;
  }

  function syncPlayErrorPlacement(event) {
    if (playError.hidden) return;
    const topOffset = (topBar.offsetTop || 0) + (topBar.offsetHeight || 0);
    if (topOffset > 0) root.style.setProperty('--computer-toast-top', `${topOffset + 6}px`);
    // Keep the button under the pointer through focusout and focusin during a click.
    const active = doc.activeElement;
    if (active && playError.contains(active)) return;
    if (event?.type === 'focusout' && playError.contains(event.relatedTarget)) return;
    playError.classList.remove('is-bottom');
    if (!active || !root.contains(active) || topBar.contains(active)) return;
    if (rectOverlap(active.getBoundingClientRect?.(), playError.getBoundingClientRect?.())) {
      playError.classList.add('is-bottom');
    }
  }

  function clearOfflineMessage() {
    if (!signal.aborted && (doc.activeElement === openFoldersBtn || doc.activeElement === dismissAlert)) {
      folderButton.focus({ preventScroll: true });
    }
    clearTimeout(offlineMessageTimer);
    offlineMessageTimer = undefined;
    clearTimeout(playErrorLiveTimer);
    playErrorLiveTimer = undefined;
    playErrorLive.textContent = '';
    playErrorDisconnected = false;
    playErrorText.textContent = '';
    playError.hidden = openFoldersBtn.hidden = true;
    playErrorObserver?.disconnect();
    playError.classList.remove('is-bottom');
    clearRejectionFlash();
  }

  function invalidatePlayFeedback() {
    playAttempt++;
    clearOfflineMessage();
  }

  function targetRow(target) {
    return target?.closest?.('tr') || (target?.tagName === 'TR' ? target : null);
  }

  function showPlayError(message, {
    target, targetProvided = target !== undefined, expectedRowIdentity, disconnected = false, transient = false,
  } = {}) {
    clearOfflineMessage();
    playError.dataset.tone = 'danger';
    playError.hidden = false;
    playErrorText.textContent = message;
    playErrorDisconnected = Boolean(disconnected);
    syncPlayErrorAction();
    syncPlayErrorPlacement();
    playErrorObserver?.observe(topBar);
    playErrorObserver?.observe(notes);
    playErrorObserver?.observe(playError);
    // Give assistive technology a separate update even on an identical retry.
    playErrorLiveTimer = setTimeout(() => {
      playErrorLiveTimer = undefined;
      if (!signal.aborted && !playError.hidden) playErrorLive.textContent = message;
    }, 50);
    if (!transient) return;

    const active = doc.activeElement;
    let flashTarget = null;
    if (!targetProvided) {
      if (results.contains(active)) flashTarget = active?.closest?.('tr, .computer-album-card, button');
    } else if (target && target.isConnected !== false && root.contains(target)
        && (expectedRowIdentity === undefined || targetRow(target)?.dataset?.rowIdentity === expectedRowIdentity)) {
      flashTarget = target;
    }
    rejectedNodes.push(playError);
    if (flashTarget) {
      rejectedNodes.push(flashTarget);
      const rowPlay = flashTarget.querySelector?.('.computer-row-play');
      if (rowPlay) rejectedNodes.push(rowPlay);
    }
    if (!toolbar.hidden && !folderButton.hidden && (disconnected || folderButton.classList.contains('has-offline'))) {
      rejectedNodes.push(folderButton);
    }
    // Flush the class removal once so even a rapid retry restarts the flash.
    void playError.offsetWidth;
    for (const node of rejectedNodes) node.classList.add('is-play-rejected');
    rejectionTimer = setTimeout(clearRejectionFlash, 850);
    offlineMessageTimer = setTimeout(clearOfflineMessage, 5_000);
  }

  function onOffline(target) {
    playAttempt++;
    reportOfflineComputerFolder();
    showPlayError(computerOpenMessage({ code: 'COMPUTER_FOLDER_OFFLINE' }), { target, disconnected: true, transient: true });
    return false;
  }

  function onMissing(target) {
    playAttempt++;
    reportMissingComputerFile();
    showPlayError(computerOpenMessage({ code: 'COMPUTER_FILE_GONE' }), { target, transient: true });
    return false;
  }

  function missing(entry) { return Boolean(entry?.missing || (entry?.id != null && getSnapshot().missingFiles?.has(entry.id))); }

  function playFrom(entries, index, opts, scope, target) {
    if (offline(entries[index])) return onOffline(target);
    if (missing(entries[index])) return onMissing(target);
    const attempt = ++playAttempt;
    const targetProvided = target !== undefined;
    const expectedRowIdentity = targetRow(target)?.dataset?.rowIdentity;
    clearOfflineMessage();
    const resolvedScope = scope ?? opts?.scope ?? null;
    let refused = false;
    function onSelectionRefusal({ message, disconnected }) {
      if (signal.aborted || attempt !== playAttempt) return;
      refused = true;
      showPlayError(message, { target, targetProvided, expectedRowIdentity, disconnected: Boolean(disconnected), transient: true });
    }
    function failed() {
      if (!refused && !signal.aborted && attempt === playAttempt) {
        showPlayError('This file could not be played.');
      }
      return false;
    }
    try {
      const result = runWithComputerScope(resolvedScope, () => play(entries, index, opts), onSelectionRefusal);
      return Promise.resolve(result).then(value => refused ? false : value, failed);
    } catch {
      return failed();
    }
  }

  // Play folder in the Audiobooks folder view. A folder that holds exactly one
  // book plays as that book, so resume and bookmarks follow the book; other
  // folders skip files that are gone or unreadable, keeping the chosen one so
  // an offline pick still reports the missing drive.
  function playBookFolder(entries, index, opts, scope, target) {
    const chosen = entries[index];
    if (!chosen) return undefined;
    const key = computerBookKey(chosen);
    const book = opts?.shuffle !== true && entries.every((entry) => computerBookKey(entry) === key)
      ? groupByKey(collection('audiobooks'), key) : null;
    if (book && book.entries.length === entries.length) {
      const ids = new Set(book.entries.map((entry) => entry.id));
      const at = book.entries.findIndex((entry) => entry.id === chosen.id);
      if (at >= 0 && entries.every((entry) => ids.has(entry.id))) {
        const resumeAt = opts?.resume ? bookResumeIndex(book) : -1;
        const targetIndex = resumeAt >= 0 ? resumeAt : at;
        const { resume: _resume, ...playOpts } = opts || {};
        return playFrom(book.entries, targetIndex, { ...bookPlaybackOptions(book), ...playOpts }, undefined, target);
      }
    }
    const list = entries.filter((entry) => entry === chosen
      || (!entry.error && !offline(entry) && !missing(entry)));
    return playFrom(list, list.indexOf(chosen), opts, scope, target);
  }

  function reset({ preserveAttempt = false, preserveFeedback = false } = {}) {
    if (!preserveAttempt || signal.aborted) playAttempt++;
    if (!preserveFeedback || signal.aborted) clearOfflineMessage();
  }

  return {
    playError, playErrorLive, showPlayError, syncPlayErrorPlacement, syncPlayErrorAction, reset, invalidatePlayFeedback,
    playFrom, playBookFolder, missing, onOffline, onMissing,
    get confirmingRefusal() { return offlineMessageTimer != null; },
  };
}
