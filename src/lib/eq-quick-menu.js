/** Bottom-bar Quick EQ preset popover menu, portaled onto document.body. */

import {
  getEffectiveEq, getEqPreset, hasFavoriteEq, isEqCurveFlat,
  loadEqState, saveEqState, setEqBypassed, setScopedEq, setStationEqPreset,
} from './eq-store.js';
import { BUILT_IN_EQ_PRESETS, customEqPresetId } from './eq-presets.js';
import { applyCurrentEq } from './player.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit, getState, isFavorite, subscribe } from './state.js';

let activeMenu = null;

function makeEl(tag, classes = [], attrs = {}) {
  const node = document.createElement(tag);
  for (const name of classes) {
    if (name) node.classList.add(name);
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, String(value));
  }
  return node;
}

function clearChildren(node) {
  if (typeof node.replaceChildren === 'function') {
    node.replaceChildren();
    return;
  }
  if (Array.isArray(node.children)) {
    while (node.children.length) {
      const child = node.children.pop();
      child?.remove?.();
    }
  }
}

function nodeInside(container, target) {
  if (!container || !target) return false;
  if (container === target) return true;
  if (typeof container.contains === 'function') return container.contains(target);
  if (Array.isArray(container.children)) {
    return container.children.some((child) => nodeInside(child, target));
  }
  return false;
}

function activateElement(node) {
  if (!node || node.disabled || node.getAttribute?.('aria-disabled') === 'true') return;
  if (typeof node.click === 'function') node.click();
  else node.dispatchEvent?.(new Event('click'));
}

function currentContext(eq) {
  const item = getState().currentItem || null;
  const itemId = item?.id || '';
  const favorited = Boolean(itemId && isFavorite(itemId));
  const assignedId = itemId && Object.hasOwn(eq.assignments, itemId) ? eq.assignments[itemId] : '';
  const assigned = assignedId ? getEqPreset(eq, assignedId) : null;
  const effective = getEffectiveEq(eq, itemId, favorited);
  const stationFavorite = !assigned && hasFavoriteEq(eq, itemId, favorited);
  const scopeLabel = assigned || stationFavorite ? (item?.title || 'This station') : 'Main EQ';
  const activePresetId = assigned ? assigned.id : effective.presetId;
  return { item, itemId, favorited, assigned, effective, stationFavorite, scopeLabel, activePresetId };
}

function placeMenu(menu, trigger) {
  const eqButton = document.getElementById('player-eq');
  const triggerRect = trigger.getBoundingClientRect?.();
  const anchorRect = eqButton?.getBoundingClientRect?.() || triggerRect;
  if (!triggerRect || !anchorRect) return;
  const margin = 8;
  const gap = 8;
  const vw = globalThis.window?.innerWidth || document.documentElement?.clientWidth || 1024;
  const vh = globalThis.window?.innerHeight || document.documentElement?.clientHeight || 768;
  const menuRect = menu.getBoundingClientRect?.() || { width: 248, height: 320 };
  const menuW = menuRect.width || 248;
  const menuH = menuRect.height || 320;
  let left = anchorRect.left;
  if (left + menuW > vw - margin) left = triggerRect.right - menuW;
  left = Math.max(margin, Math.min(left, vw - menuW - margin));
  const topRef = Math.min(anchorRect.top, triggerRect.top);
  const bottomRef = Math.max(anchorRect.bottom, triggerRect.bottom);
  let top = topRef - menuH - gap;
  if (top < margin) {
    const spaceBelow = vh - bottomRef - gap - margin;
    top = spaceBelow >= menuH ? bottomRef + gap : Math.max(margin, topRef - menuH - gap);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

export function closeEqQuickMenu({ restoreFocus = false } = {}) {
  if (!activeMenu) return;
  const { element, trigger, cleanup } = activeMenu;
  activeMenu = null;
  cleanup();
  trigger?.setAttribute?.('aria-expanded', 'false');
  element?.remove?.();
  if (restoreFocus) trigger?.focus?.();
}

export function openEqQuickMenu(trigger, { focus = 'active', applyEq = applyCurrentEq } = {}) {
  if (!trigger || trigger.disabled) return null;
  closeEqQuickMenu({ restoreFocus: false });

  const menu = makeEl('div', ['eq-quick-menu'], {
    role: 'menu',
    'aria-label': 'Quick select EQ preset',
  });
  menu.dataset.eqQuickMenu = 'true';

  const state = {
    element: menu,
    trigger,
    items: [],
    applyEq,
    cleanup() {},
  };

  let suppressingRefresh = false;

  function commitEq(nextEq, item, itemId) {
    let failed = false;
    saveEqState(nextEq, undefined, () => { failed = true; });
    if (failed) return false;
    scheduleProfileHandoff();
    applyEq({ immediate: true });
    emit('eq-user-gesture', { item });
    suppressingRefresh = true;
    try {
      emit('eq-change', { source: 'eq-quick-menu', itemId });
    } finally {
      suppressingRefresh = false;
    }
    return true;
  }

  function applyPreset(presetId) {
    const eq = loadEqState();
    const preset = getEqPreset(eq, presetId);
    if (!preset) return;
    const ctx = currentContext(eq);
    let nextEq;
    if (ctx.assigned) {
      nextEq = setStationEqPreset(eq, [ctx.itemId], preset.id);
      if (nextEq.global.bypassed) nextEq = setEqBypassed(nextEq, ctx.itemId, ctx.favorited, false);
    } else {
      nextEq = setScopedEq(eq, ctx.itemId, ctx.stationFavorite, { ...preset.curve, bypassed: false });
    }
    if (commitEq(nextEq, ctx.item, ctx.itemId)) {
      closeEqQuickMenu({ restoreFocus: false });
    }
  }

  function resetToFlat() {
    const eq = loadEqState();
    const ctx = currentContext(eq);
    if (isEqCurveFlat(ctx.effective)) return;
    applyPreset('flat');
  }

  function enabledItems() {
    return state.items.filter((node) => !node.disabled && node.getAttribute?.('aria-disabled') !== 'true');
  }

  function focusItem(which) {
    const list = enabledItems();
    if (!list.length) return;
    const active = document.activeElement;
    const index = list.indexOf(active);
    let next = 0;
    if (which === 'last') next = list.length - 1;
    else if (which === 'next') next = index < 0 ? 0 : (index + 1) % list.length;
    else if (which === 'previous') next = index <= 0 ? list.length - 1 : index - 1;
    else if (which === 'active') {
      const checked = list.findIndex((node) => node.getAttribute?.('aria-checked') === 'true'
        && node.getAttribute?.('role') === 'menuitemradio');
      next = checked >= 0 ? checked : 0;
    }
    list[next]?.focus?.();
  }

  function makePresetButton(id, name, isActive) {
    const btn = makeEl('button', ['eq-quick-item', isActive ? 'is-active' : ''], {
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': isActive ? 'true' : 'false',
    });
    btn.dataset.eqQuickPreset = id;
    const label = makeEl('span', ['eq-quick-name']);
    label.textContent = name;
    btn.appendChild(label);
    btn.addEventListener('click', () => applyPreset(id));
    state.items.push(btn);
    return btn;
  }

  function render() {
    clearChildren(menu);
    state.items = [];
    const eq = loadEqState();
    const ctx = currentContext(eq);
    const flat = isEqCurveFlat(ctx.effective);

    // Header row: scope + quick Flat reset pill.
    const header = makeEl('div', ['eq-quick-header'], { role: 'none' });
    const titleWrap = makeEl('div', ['eq-quick-title-wrap'], { role: 'none' });
    const title = makeEl('span', ['eq-quick-title']);
    title.textContent = 'EQ Presets';
    const scope = makeEl('span', ['eq-quick-scope']);
    scope.textContent = ctx.scopeLabel;
    titleWrap.appendChild(title);
    titleWrap.appendChild(scope);
    header.appendChild(titleWrap);

    const flatBtn = makeEl('button', [
      'eq-quick-flat',
      flat ? 'is-flat' : '',
    ], {
      type: 'button',
      role: 'menuitem',
      'aria-label': flat ? 'Equalizer is flat' : 'Reset equalizer to flat',
    });
    flatBtn.dataset.eqQuickAct = 'reset';
    flatBtn.textContent = 'Flat';
    if (flat) {
      flatBtn.disabled = true;
      flatBtn.setAttribute('aria-disabled', 'true');
      flatBtn.setAttribute('aria-current', 'true');
    }
    flatBtn.addEventListener('click', resetToFlat);
    state.items.push(flatBtn);
    header.appendChild(flatBtn);
    menu.appendChild(header);

    menu.appendChild(makeEl('div', ['eq-quick-sep'], { role: 'separator' }));

    // Preset list: custom presets first, then built-in presets unless hidden.
    // Built-in 'flat' is omitted because Flat is always in the header pill.
    const list = makeEl('div', ['eq-quick-list'], { role: 'none' });
    const customEntries = Object.entries(eq.customPresets);
    if (customEntries.length || eq.hideBuiltInPresets) {
      const customHeading = makeEl('div', ['eq-quick-section-label'], { role: 'presentation' });
      customHeading.textContent = 'Custom presets';
      list.appendChild(customHeading);
      if (customEntries.length) {
        for (const [key, preset] of customEntries) {
          const id = customEqPresetId(key);
          list.appendChild(makePresetButton(id, preset.name, ctx.activePresetId === id));
        }
      } else {
        const empty = makeEl('div', ['eq-quick-empty'], { role: 'presentation' });
        empty.textContent = 'No custom presets yet';
        list.appendChild(empty);
      }
    }

    if (!eq.hideBuiltInPresets) {
      if (customEntries.length) {
        list.appendChild(makeEl('div', ['eq-quick-sep'], { role: 'separator' }));
      }
      const builtInHeading = makeEl('div', ['eq-quick-section-label'], { role: 'presentation' });
      builtInHeading.textContent = 'Built-in presets';
      list.appendChild(builtInHeading);
      for (const entry of BUILT_IN_EQ_PRESETS) {
        if (entry.id === 'flat') continue;
        list.appendChild(makePresetButton(entry.id, entry.name, ctx.activePresetId === entry.id));
      }
    }
    menu.appendChild(list);

    placeMenu(menu, trigger);
  }

  const onOutsidePointerDown = (event) => {
    const target = event.target;
    if (nodeInside(menu, target) || nodeInside(trigger, target)) return;
    closeEqQuickMenu({ restoreFocus: false });
  };

  const onKeyDown = (event) => {
    if (activeMenu !== state) return;
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeEqQuickMenu({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      closeEqQuickMenu({ restoreFocus: false });
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault?.();
      focusItem('next');
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault?.();
      focusItem('previous');
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault?.();
      focusItem('first');
      return;
    }
    if (event.key === 'End') {
      event.preventDefault?.();
      focusItem('last');
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const focused = document.activeElement;
      if (state.items.includes(focused)) {
        event.preventDefault?.();
        activateElement(focused);
      }
    }
  };

  const onWindowDismiss = () => closeEqQuickMenu({ restoreFocus: false });
  const onResize = () => {
    if (activeMenu !== state) return;
    if (trigger.isConnected !== false && document.getElementById('app')?.classList.contains('is-mpv')) placeMenu(menu, trigger);
    else onWindowDismiss();
  };
  const onStateRefresh = () => {
    if (!suppressingRefresh && activeMenu === state) render();
  };

  const unsubscribers = [
    subscribe('eq-open', onWindowDismiss),
    subscribe('mode-change', onWindowDismiss),
    subscribe('eq-change', onStateRefresh),
    subscribe('current-item', onStateRefresh),
    subscribe('favorites-change', onStateRefresh),
    subscribe('eq-scope-change', onStateRefresh),
  ];

  state.cleanup = () => {
    document.removeEventListener?.('pointerdown', onOutsidePointerDown, true);
    document.removeEventListener?.('keydown', onKeyDown, true);
    globalThis.window?.removeEventListener?.('resize', onResize, true);
    globalThis.window?.removeEventListener?.('blur', onWindowDismiss);
    for (const unsub of unsubscribers) unsub();
  };

  activeMenu = state;
  trigger.setAttribute('aria-expanded', 'true');
  document.body.appendChild(menu);
  render();
  document.addEventListener?.('pointerdown', onOutsidePointerDown, true);
  document.addEventListener?.('keydown', onKeyDown, true);
  // Re-anchor before the MPV resize listener checks for overlap.
  globalThis.window?.addEventListener?.('resize', onResize, true);
  globalThis.window?.addEventListener?.('blur', onWindowDismiss);
  focusItem(focus);
  return menu;
}

export function initEqQuickMenu({ button = null, applyEq = applyCurrentEq } = {}) {
  const trigger = button || globalThis.document?.getElementById?.('player-eq-quick');
  if (!trigger) {
    return {
      destroy() {
        closeEqQuickMenu({ restoreFocus: false });
      },
    };
  }

  const onClick = (event) => {
    event?.stopPropagation?.();
    if (trigger.disabled) return;
    if (activeMenu?.trigger === trigger) {
      closeEqQuickMenu({ restoreFocus: false });
      return;
    }
    openEqQuickMenu(trigger, { focus: 'active', applyEq });
  };

  const onKeyDown = (event) => {
    if (trigger.disabled) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault?.();
    event.stopPropagation?.();
    openEqQuickMenu(trigger, { focus: event.key === 'ArrowUp' ? 'last' : 'first', applyEq });
  };

  trigger.addEventListener('click', onClick);
  trigger.addEventListener('keydown', onKeyDown);

  return {
    destroy() {
      trigger.removeEventListener('click', onClick);
      trigger.removeEventListener('keydown', onKeyDown);
      if (activeMenu?.trigger === trigger) closeEqQuickMenu({ restoreFocus: false });
    },
  };
}
