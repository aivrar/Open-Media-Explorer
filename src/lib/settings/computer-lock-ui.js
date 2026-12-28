import { getState, emit, saveSettings, subscribe } from '../state.js';
import {
  COMPUTER_LOCK_EVENT, createComputerMediaLock, hasComputerMediaLock, isComputerMediaLocked, lockComputerMediaNow,
  markComputerMediaUnlocked, unlockComputerMedia, validateComputerLockSecret, verifyComputerMediaLock,
} from '../computer-lock.js';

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
