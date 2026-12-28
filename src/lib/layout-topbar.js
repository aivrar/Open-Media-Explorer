import { syncTopTabs } from './top-tabs.js';
import {
  BUILTIN_TAB_IDS, activeTopTabs, isDedicatedTab, layoutTabLabel, normalizeUiLayout,
} from './layout-config.js';

export function syncLayoutTopbar(nav, settings, activeMode, { editing = false, doc = document } = {}) {
  const visible = activeTopTabs(settings);
  const classic = !editing && !settings.uiLayout?.customized;
  const order = classic ? BUILTIN_TAB_IDS : [...visible, ...BUILTIN_TAB_IDS.filter(id => !visible.includes(id))];
  const buttons = new Map();
  for (const button of [...nav.children]) {
    const id = button.dataset.mode;
    if (button.classList.contains('is-custom-tab') && !visible.includes(id)) button.remove();
    else buttons.set(id, button);
  }
  // Leave unchanged nodes in place, including a focused tab and the Browser
  // button watched by the audio indicator. Never rebuild the nav's contents.
  for (const [index, id] of order.entries()) {
    let button = buttons.get(id);
    if (!button && isDedicatedTab(id)) {
      button = doc.createElement('button');
      button.type = 'button';
      button.className = 'mode-btn is-custom-tab';
      button.dataset.mode = id;
      button.textContent = layoutTabLabel(id);
    }
    if (!button) continue;
    if (nav.children[index] !== button) nav.insertBefore(button, nav.children[index] || null);
    if (!classic) button.hidden = !visible.includes(id);
    const editable = editing && !button.hidden;
    button.classList.toggle('is-layout-editing', editable);
    if (editable) {
      button.setAttribute('draggable', 'true');
      button.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Delete');
    } else {
      button.removeAttribute('draggable');
      button.removeAttribute('aria-keyshortcuts');
      button.classList.remove('is-layout-drop', 'is-drop-after');
    }
    const selected = id === activeMode && visible.includes(id);
    button.classList.toggle('is-active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (classic) return syncTopTabs(settings, nav.children, activeMode);
  return visible.includes(activeMode) ? activeMode : visible[0];
}

export function applyLayoutDocumentState(rootEl, settings, editing = false) {
  const { chrome } = normalizeUiLayout(settings?.uiLayout);
  const data = rootEl.dataset;
  data.layoutEditing = String(editing);
  data.layoutLocked = String(!editing);
  for (const [key, enabled] of Object.entries(chrome)) {
    if (key.startsWith('show')) data['chrome' + key.slice(4)] = editing || enabled ? 'on' : 'off';
  }
  data.chromeCenterPlayerControls = chrome.centerPlayerControls ? 'on' : 'off';
  data.chromeCompactTopbar = !editing && chrome.compactTopbar ? 'on' : 'off';
  rootEl.classList.toggle('is-compact-topbar', !editing && chrome.compactTopbar);
}
