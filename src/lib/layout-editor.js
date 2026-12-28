import {
  activeTopTabs, applyLayoutPreset, availableTabsToAdd, isDedicatedTab, layoutTabLabel, LAYOUT_PRESETS,
} from './layout-config.js';

const CHROME_LABELS = {
  showTopbarSleep: 'Sleep timer',
  showTopbarSongLog: 'Song log',
  showTopbarFullscreen: 'Full screen',
  showPlayerEq: 'Show EQ button',
  showPlayerPicture: 'Show Picture button',
  centerPlayerControls: 'Center playback controls',
  showRemoveAllFavorites: 'Show "Remove all favorites"',
  showComputerViewSwitchers: 'File view & folder layout switchers',
  showComputerPersonalStrip: 'Favorites and playlists',
  showComputerExpandLock: 'Folder expand lock',
  showComputerRescan: 'Rescan button',
  compactTopbar: 'Compact topbar',
};

// The controller owns only the editing session. It reads the current settings
// for each operation so changes made in Appearance are immediately available.
export function createLayoutEditor({ doc = document, getState, saveSettings, setMode, onEditingChange }) {
  const app = doc.getElementById('app');
  const nav = doc.getElementById('modes-nav');
  const win = doc.defaultView;
  const tabs = () => activeTopTabs(getState().settings);
  let controls;
  let popup;
  let dragId;
  let dropTarget;

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, action, className = 'btn') {
    const node = element('button', className, label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function focusTab(id = getState().mode) {
    const tab = [...nav.children].find(node => !node.hidden && node.dataset.mode === id);
    tab?.focus();
    tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function sync() {
    if (!controls) return;
    const { settings, mode } = getState();
    const visible = tabs();
    const index = visible.indexOf(mode);
    const { preset, custom, left, right, remove, add, selected, status } = controls;
    const label = layoutTabLabel(mode);
    custom.hidden = settings.uiLayout.preset !== 'custom';
    preset.value = settings.uiLayout.preset;
    selected.textContent = label;
    left.disabled = index <= 0;
    right.disabled = index < 0 || index === visible.length - 1;
    remove.disabled = index < 0 || visible.length === 1;
    add.disabled = !availableTabsToAdd(settings).length;
    const message = index < 0 ? label : `${label}, tab ${index + 1} of ${visible.length}`;
    if (status.textContent !== message) status.textContent = message;
  }

  function applyPreset(id) {
    saveSettings({ uiLayout: applyLayoutPreset(id, getState().settings.uiLayout) });
  }

  function customize(changes) {
    const current = getState().settings.uiLayout;
    saveSettings({ uiLayout: { ...current, customized: true, preset: 'custom', tabs: tabs(), ...changes } });
  }

  function move(id, to) {
    const order = tabs();
    const from = order.indexOf(id);
    if (from < 0 || from === to || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    customize({ tabs: order });
    focusTab(id);
  }

  function removeTab(id) {
    const order = tabs();
    const index = order.indexOf(id);
    if (order.length <= 1 || index < 0) return;
    order.splice(index, 1);
    // Switch first, while both tabs exist, to avoid drawing a fallback view.
    if (getState().mode === id) setMode(order[index] || order[index - 1]);
    customize({ tabs: order });
    focusTab();
  }

  function dismiss(restore = false) {
    if (!popup) return;
    const { panel, trigger, invoker, listeners } = popup;
    popup = null;
    listeners.abort();
    panel.remove();
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (restore) {
      if (invoker?.isConnected && !invoker.hidden && !invoker.disabled && invoker.checkVisibility?.() !== false) {
        invoker.focus({ preventScroll: true });
      } else focusTab();
    }
  }

  function showPanel(panel, trigger, point, invoker = trigger) {
    const listeners = new AbortController();
    popup = { panel, trigger, invoker, listeners };
    trigger?.setAttribute('aria-expanded', 'true');
    app.append(panel);
    function place() {
      const rect = trigger?.getBoundingClientRect?.();
      const x = point?.x ?? rect?.left ?? 8;
      const y = point?.y ?? (rect?.bottom ?? 0) + 6;
      const left = Math.max(8, Math.min(x, win.innerWidth - panel.offsetWidth - 8));
      const top = Math.max(8, Math.min(y, win.innerHeight - panel.offsetHeight - 8));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
    }
    place();
    const outside = event => {
      if (!panel.contains(event.target) && !trigger?.contains(event.target)) {
        dismiss(!trigger && event.type === 'pointerdown');
      }
    };
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss(true);
    }, { signal: listeners.signal });
    const options = { capture: true, signal: listeners.signal };
    doc.addEventListener('pointerdown', outside, options);
    doc.addEventListener('focusin', outside, options);
    win.addEventListener('resize', place, options);
    panel.querySelector('button, input')?.focus();
  }

  function togglePanel(trigger, title, fill) {
    const open = popup?.trigger === trigger;
    dismiss();
    if (open) return;
    const panel = element('div', 'layout-popover');
    panel.id = trigger.getAttribute('aria-controls');
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', title);
    fill(panel);
    showPanel(panel, trigger);
  }

  function addChoices(panel) {
    const available = availableTabsToAdd(getState().settings);
    for (const dedicated of [true, false]) {
      const choices = available.filter(id => isDedicatedTab(id) === dedicated);
      if (!choices.length) continue;
      panel.append(element('div', 'layout-heading', dedicated ? 'Dedicated tabs' : 'Built-in tabs'));
      for (const id of choices) {
        panel.append(button(layoutTabLabel(id), () => {
          dismiss();
          customize({ tabs: [...tabs(), id] });
          setMode(id);
          focusTab(id);
        }, 'layout-choice'));
      }
    }
  }

  function chromeChoices(panel) {
    panel.append(element('p', 'layout-hint', 'Visibility changes apply when you lock the layout. Preview centered playback controls here.'));
    for (const [key, label] of Object.entries(CHROME_LABELS)) {
      const row = element('label', 'layout-choice');
      const input = element('input');
      input.type = 'checkbox';
      input.dataset.chrome = key;
      input.checked = getState().settings.uiLayout.chrome[key];
      input.addEventListener('change', () => {
        customize({ chrome: { ...getState().settings.uiLayout.chrome, [key]: input.checked } });
      });
      row.append(input, element('span', '', label));
      panel.append(row);
    }
  }

  function openContextMenu(event) {
    const invoker = event.target?.closest?.('.mode-btn') || doc.activeElement;
    dismiss();
    const panel = element('div', 'layout-popover layout-context-menu');
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', 'Layout');
    const items = [];
    function menuItem(label, action) {
      const item = button(label, () => {
        action();
        dismiss(true);
      }, 'layout-choice');
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
      items.push(item);
      panel.append(item);
      return item;
    }
    menuItem(controls ? 'Lock Layout' : 'Edit Layout', () => setEditing(!controls));
    panel.append(element('div', 'layout-heading', 'Layout presets'));
    for (const [id, { label }] of Object.entries(LAYOUT_PRESETS)) {
      const item = menuItem(label, () => applyPreset(id));
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(getState().settings.uiLayout.preset === id));
    }
    menuItem('Reset layout to default', () => applyPreset('default'));
    panel.addEventListener('keydown', e => {
      const i = items.indexOf(doc.activeElement);
      const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 };
      if (!Object.hasOwn(next, e.key)) return;
      e.preventDefault();
      items[(next[e.key] + items.length) % items.length].focus();
    });
    const rect = event.target?.getBoundingClientRect?.();
    const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY }
      : { x: rect?.left, y: rect?.bottom };
    showPanel(panel, null, point, invoker);
  }

  function clearDropTarget() {
    dropTarget?.classList.remove('is-layout-drop', 'is-drop-after');
    dropTarget = null;
  }

  function endDrag() {
    clearDropTarget();
    dragId = null;
  }

  function bindTabEditing(signal) {
    const tab = event => event.target.closest('.is-layout-editing');
    nav.addEventListener('keydown', event => {
      const id = tab(event)?.dataset.mode;
      if (!id || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const moveKey = event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key);
      if (!moveKey && (event.altKey || event.key !== 'Delete')) return;
      event.preventDefault();
      event.stopPropagation();
      if (moveKey) move(id, tabs().indexOf(id) + (event.key === 'ArrowLeft' ? -1 : 1));
      else if (!event.repeat) removeTab(id);
    }, { signal });
    nav.addEventListener('dragstart', event => {
      dragId = tab(event)?.dataset.mode;
      if (!dragId) return;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('application/x-layout-tab', dragId);
    }, { signal });
    nav.addEventListener('dragover', event => {
      if (!dragId) return;
      const target = tab(event);
      clearDropTarget();
      if (!target || target.dataset.mode === dragId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      dropTarget = target;
      target.classList.add('is-layout-drop');
      const order = tabs();
      target.classList.toggle('is-drop-after', order.indexOf(dragId) < order.indexOf(target.dataset.mode));
    }, { signal });
    nav.addEventListener('dragleave', event => {
      if (!nav.contains(event.relatedTarget)) clearDropTarget();
    }, { signal });
    nav.addEventListener('drop', event => {
      if (!dragId) return;
      event.preventDefault();
      const id = dragId;
      endDrag();
      move(id, tabs().indexOf(tab(event)?.dataset.mode));
    }, { signal });
    nav.addEventListener('dragend', endDrag, { signal });
  }

  function mount() {
    const bar = element('div');
    bar.id = 'layout-editor-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Edit layout');
    const status = element('span', 'sr-only');
    status.setAttribute('aria-live', 'polite');
    const presetLabel = element('label', 'layout-preset', 'Preset');
    const preset = element('select');
    for (const [id, { label }] of Object.entries(LAYOUT_PRESETS)) {
      const option = element('option', '', label);
      option.value = id;
      preset.append(option);
    }
    const custom = element('option', '', 'Custom');
    custom.disabled = true;
    custom.value = 'custom';
    preset.append(custom);
    preset.addEventListener('change', () => applyPreset(preset.value));
    presetLabel.append(preset);
    const add = button('+ Add tab', () => togglePanel(add, 'Add tab', addChoices));
    const chrome = button('Toolbar & chrome', () => togglePanel(chrome, 'Toolbar & chrome', chromeChoices));
    for (const [trigger, id] of [[add, 'layout-add-tabs'], [chrome, 'layout-chrome']]) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-controls', id);
    }
    const group = element('div', 'layout-tab-actions');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Selected tab');
    const selected = element('strong');
    const shift = delta => move(getState().mode, tabs().indexOf(getState().mode) + delta);
    const left = button('\u2190 Move left', () => shift(-1));
    const right = button('Move right \u2192', () => shift(1));
    const remove = button('Remove tab', () => removeTab(getState().mode));
    group.append(selected, left, right, remove);
    const reset = button('Reset', () => applyPreset('default'));
    const lock = button('Lock layout', () => setEditing(false), 'btn btn-primary');
    bar.append(element('span', 'layout-pill', 'Editing layout'), status, presetLabel, add, chrome, group, reset, lock);
    app.insertBefore(bar, doc.getElementById('view-host'));
    const listeners = new AbortController();
    bindTabEditing(listeners.signal);
    controls = { bar, listeners, preset, custom, left, right, remove, add, selected, status };
  }

  function setEditing(editing) {
    dismiss();
    if (editing !== Boolean(controls)) {
      if (editing) mount();
      else {
        endDrag();
        controls.listeners.abort();
        controls.bar.remove();
        controls = null;
      }
      onEditingChange();
      focusTab();
    }
  }

  function handleEscape() {
    if (popup) dismiss(true);
    else if (controls) setEditing(false);
    else return false;
    return true;
  }

  return { get editing() { return Boolean(controls); }, get panelOpen() { return Boolean(popup); },
    setEditing, sync, openContextMenu, handleEscape };
}
