import { COMPUTER_LOCK_EVENT, isComputerMediaLocked, unlockComputerMedia } from '../lib/computer-lock.js';
import { getState, subscribe } from '../lib/state.js';

export function mountComputerLockGate(host, {
  surfaceMode = 'computer', onUnlocked, onDestroy, doc = host.ownerDocument, appState = getState, onState = subscribe,
} = {}) {
  const gate = doc.createElement('section');
  gate.className = 'computer-lock-gate';
  gate.setAttribute('aria-labelledby', 'computer-lock-title');
  gate.innerHTML = `
    <div class="computer-lock-card">
      <div class="computer-lock-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="4" y="11" width="16" height="10" rx="2"/>
          <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
        </svg>
      </div>
      <h2 id="computer-lock-title" class="computer-lock-title">Computer media is locked</h2>
      <p class="computer-lock-desc">Enter your PIN or password to browse and play your local files.</p>
      <form class="computer-lock-form" data-role="lock-form" novalidate>
        <input class="computer-lock-input" type="password" data-role="lock-input" autocomplete="off"
          placeholder="PIN or password" aria-label="Computer media PIN or password" />
        <button class="btn btn-primary" type="submit" data-role="lock-submit">Unlock</button>
      </form>
      <p class="computer-lock-error" data-role="lock-error" role="alert" hidden></p>
    </div>
  `;
  if (host.replaceChildren) host.replaceChildren(gate);
  else host.append(gate);
  const form = gate.querySelector('[data-role="lock-form"]');
  const input = gate.querySelector('[data-role="lock-input"]');
  const submit = gate.querySelector('[data-role="lock-submit"]');
  const errEl = gate.querySelector('[data-role="lock-error"]');
  let gateAlive = true;
  const reopenIfUnlocked = () => {
    if (!gateAlive || isComputerMediaLocked(appState().settings)) return;
    destroyGate();
    onUnlocked?.();
  };
  const unsubLock = onState(COMPUTER_LOCK_EVENT, reopenIfUnlocked);
  const unsubSettings = onState('settings-change', reopenIfUnlocked);
  const unsubMode = onState('mode-change', (mode) => {
    if (mode !== surfaceMode) destroyGate();
  });
  const onSubmit = async (event) => {
    event.preventDefault();
    if (!gateAlive || submit.disabled) return;
    const secret = input.value;
    if (!secret) {
      errEl.textContent = 'Enter your PIN or password.';
      errEl.hidden = false;
      input.focus?.();
      return;
    }
    submit.disabled = true;
    errEl.hidden = true;
    try {
      const ok = await unlockComputerMedia(secret, () => appState().settings, { shouldCommit: () => gateAlive });
      if (!gateAlive) return;
      if (ok) {
        reopenIfUnlocked();
        return;
      }
      errEl.textContent = 'Incorrect PIN or password.';
      errEl.hidden = false;
      input.value = '';
      input.focus?.();
    } catch (_) {
      if (!gateAlive) return;
      errEl.textContent = 'Could not verify PIN or password.';
      errEl.hidden = false;
    } finally {
      if (gateAlive) submit.disabled = false;
    }
  };
  const clearError = () => {
    errEl.hidden = true;
    errEl.textContent = '';
  };
  input.addEventListener('input', clearError);
  form.addEventListener('submit', onSubmit);
  function destroyGate() {
    if (!gateAlive) return;
    gateAlive = false;
    gate.remove?.();
    input.removeEventListener('input', clearError);
    form.removeEventListener('submit', onSubmit);
    unsubLock?.();
    unsubSettings?.();
    unsubMode?.();
    onDestroy?.();
  }
  input.focus?.();
  return destroyGate;
}
