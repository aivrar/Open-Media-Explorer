/**
 * Settings modal. Mounted on demand.
 */

import { getState } from './state.js';
import { getCachedUpdateCheck, hasAvailableUpdate, subscribeUpdateStatus } from './update-status.js';
import { bindTourReplay } from './guided-tour.js';
import { renderAppearanceTabHtml, bindAppearanceTab } from './settings/tabs/appearance.js';
import { renderPlaybackTabHtml, bindPlaybackTab } from './settings/tabs/playback.js';
import { renderContentTabHtml, bindContentTab } from './settings/tabs/content.js';
import { renderToolsTabHtml, bindToolsTab } from './settings/tabs/tools.js';
import { renderStorageTabHtml, bindStorageTab } from './settings/tabs/storage.js';
import { renderAboutTabHtml, bindAboutTab } from './settings/tabs/about.js';
import { bindUpdateCheck as bindVersionedUpdateCheck } from './settings/updates.js';

export {
  MPV_LOCAL_VIDEO_HINT, MPV_DESKTOP_NOTE, mpvSettingsSectionHtml, bindToolInstall, bindMpvSection,
} from './settings/mpv-section.js';
export { bindComputerLockControls } from './settings/computer-lock-ui.js';
export {
  PRECACHE_CACHE_DISABLED_NOTE, PRECACHE_POLL_MS, formatPrecacheStatus, bindLibraryPrecache,
} from './settings/precache.js';
export { UPDATE_CHECK_FAILED } from './settings/updates.js';
export { runCachePurge, purgeDisposableCache, CLEAR_CACHE_FAILED, bindClearCache } from './settings/cache-clear.js';
export {
  PROCESSOR_USE_HINT, PROCESSOR_LIMIT_RANGE_TEXT, PROCESSOR_LIMIT_NOTE_MS, PROCESSOR_LIMIT_HINTS, bindProcessorUse,
  openProcessorAbout,
} from './settings/processor.js';

const VERSION = '0.2.108';

// Both the About panel and direct callers use the same release fallback.
export function bindUpdateCheck(options) {
  return bindVersionedUpdateCheck(options, VERSION);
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
    ...renderAppearanceTabHtml(),
    ...renderPlaybackTabHtml(),
    ...renderContentTabHtml(),
    ...renderToolsTabHtml(),
    ...renderStorageTabHtml(),
    ...renderAboutTabHtml(VERSION),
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

  let disposed = false;
  const { unsubscribeTunerVisualizer, unsubscribeTabControls } = bindAppearanceTab(root, state, close);
  const { unsubscribePlayback, unsubscribeNight } = bindPlaybackTab(root, state);
  const stopLockControls = bindContentTab(root, state);
  const tools = bindToolsTab(root, state);
  const storage = bindStorageTab(root, { tools, close });
  const { stopPackControls, stopShaderPacks } = storage;
  const { checkUpdates, unsubscribeStartupToggle, updateCheck } = bindAboutTab(root, state, {
    bindUpdateCheck,
    isDisposed: () => disposed,
    onRefreshed: followUpdateFocus,
  });

  function followUpdateFocus() {
    updatesRefreshing = false;
    // Only follow a badge jump that left focus on the temporary Check button.
    const follow = focusUpdatesPending && !disposed && document.activeElement === focusUpdatesTarget;
    focusUpdatesPending = false;
    if (follow && canFocusSetting(root.querySelector('#settings-panel-about'))
      && (checkUpdates.disabled || canFocusSetting(root.querySelector('#setting-update-install')))) {
      focusUpdatesSection(root);
    }
  }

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
    storage.destroy();
    tools.destroy();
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
