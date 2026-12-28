/** Bottom-bar Quick EQ preset popover menu, portaled onto document.body. */

import { eqPosition } from './eq-placement.js';
import {
  loadComputerEqPins, getEqPreset, hasFavoriteEq, isEqCurveFlat,
  loadEqState, saveEqState, setEqBypassed, setScopedEq, setStationEqPreset,
} from './eq-store.js';
import { BUILT_IN_EQ_PRESETS, customEqPresetId } from './eq-presets.js';
import {
  currentComputerPin, effectiveItemEq, sectionTarget,
} from './eq-computer-pins.js';
import { assignEqPin, clearEqPin, hasStationEqPin, resolveEqPin } from './eq-station-pins.js';
import { watchToastLayer } from './favorite-undo.js';
import { carriesFiles } from './playlist-drop.js';
import { playerActions } from './player-actions.js';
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
  const pin = currentComputerPin(item, eq);
  const assigned = pin?.preset || (assignedId ? getEqPreset(eq, assignedId) : null);
  const effective = effectiveItemEq(eq, item, favorited, pin);
  const stationFavorite = !assigned && hasFavoriteEq(eq, itemId, favorited);
  const scopeLabel = pin ? pin.label : assigned || stationFavorite ? (item?.title || 'This station') : 'Main EQ';
  const activePresetId = assigned ? assigned.id : effective.presetId;
  return { item, itemId, favorited, pin, assigned, effective, stationFavorite, scopeLabel, activePresetId };
}

function placeMenu(menu, trigger) {
  const eqButton = menu.dataset.pin ? trigger : document.getElementById('player-eq');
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
  const topRef = Math.min(anchorRect.top, triggerRect.top);
  const bottomRef = Math.max(anchorRect.bottom, triggerRect.bottom);
  let top = topRef - menuH - gap;
  if (top < margin) {
    const spaceBelow = vh - bottomRef - gap - margin;
    top = spaceBelow >= menuH ? bottomRef + gap : Math.max(margin, topRef - menuH - gap);
  }
  const dock = document.getElementById('video-dock');
  const picture = dock && !dock.hidden && document.getElementById('app')?.classList.contains('has-video')
    ? dock.getBoundingClientRect() : null;
  const placed = eqPosition({ left, top, width: menuW, height: menuH }, picture, vw, vh, margin);
  menu.style.left = placed.left + 'px';
  menu.style.top = placed.top + 'px';
}

export function repositionEqQuickMenu() {
  if (activeMenu && activeMenu.trigger.isConnected !== false) {
    placeMenu(activeMenu.element, activeMenu.trigger);
  }
}

export function closeEqQuickMenu({ restoreFocus = false } = {}) {
  if (!activeMenu) return;
  const { element, trigger, cleanup } = activeMenu;
  // Removing the source during a native drag can cancel it before drop.
  if (draggedPreset && element.classList.contains('is-dragging-preset')) return;
  activeMenu = null;
  cleanup();
  trigger?.setAttribute?.('aria-expanded', 'false');
  element?.remove?.();
  if (restoreFocus) trigger?.focus?.();
}

export function releaseEqControl(node) {
  if (hovered === node) highlight(null);
  if (nodeInside(node, activeMenu?.trigger)) closeEqQuickMenu();
}

export function openEqQuickMenu(trigger, { focus = 'active', applyEq = playerActions?.applyCurrentEq, target = null, resolveTarget = () => target } = {}) {
  if (!trigger || trigger.disabled || draggedPreset) return null;
  closeEqQuickMenu({ restoreFocus: false });

  const menu = makeEl('div', ['eq-quick-menu'], {
    role: 'menu',
    'aria-label': 'Quick select EQ preset',
  });
  menu.dataset.eqQuickMenu = 'true';
  if (target) {
    menu.dataset.pin = 'true';
    menu.setAttribute('aria-label', 'Pin EQ to ' + target.name);
  }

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
    applyEq?.({ immediate: true });
    emit('eq-user-gesture', { item });
    suppressingRefresh = true;
    try {
      emit('eq-change', { source: 'eq-quick-menu', itemId });
    } finally {
      suppressingRefresh = false;
    }
    return true;
  }

  function pinPreset(destination, presetId) {
    const currentTarget = destination === target ? resolveTarget() : destination;
    if (!currentTarget) {
      closeEqQuickMenu({ restoreFocus: true });
      return;
    }
    suppressingRefresh = true;
    try {
      if (presetId ? assignEqPin(currentTarget, presetId) : clearWithUndo(currentTarget)) {
        closeEqQuickMenu({ restoreFocus: true });
        if (trigger.hidden) trigger.parentElement?.querySelector('.card-open')?.focus();
      } else showPinStatus('EQ pin could not be saved.');
    } finally {
      suppressingRefresh = false;
    }
  }

  function applyPreset(presetId) {
    if (target) return pinPreset(target, presetId);
    const eq = loadEqState();
    const preset = getEqPreset(eq, presetId);
    if (!preset) return;
    const ctx = currentContext(eq);
    if (ctx.pin) return pinPreset(ctx.pin.source, presetId);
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
      tabindex: '-1',
      'aria-checked': isActive ? 'true' : 'false',
    });
    btn.dataset.eqQuickPreset = id;
    if (!target) enablePresetDrag(btn, id, menu);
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
    const pins = target && loadComputerEqPins();
    const currentTarget = target && resolveTarget();
    const pin = currentTarget && resolveEqPin(currentTarget, pins, eq);
    const ctx = target ? {
      scopeLabel: target.name, activePresetId: pin?.preset.id,
    } : currentContext(eq);
    const flat = !target && isEqCurveFlat(ctx.effective);

    // Header row: scope + quick Flat reset pill.
    const header = makeEl('div', ['eq-quick-header'], { role: 'none' });
    const titleWrap = makeEl('div', ['eq-quick-title-wrap'], { role: 'none' });
    const title = makeEl('span', ['eq-quick-title']);
    title.textContent = target ? 'Pin EQ to' : 'EQ Presets';
    const scope = makeEl('span', ['eq-quick-scope']);
    scope.textContent = ctx.scopeLabel;
    scope.title = ctx.scopeLabel;
    if (target && pin) {
      const info = makeEl('span', ['eq-pin-source']);
      info.textContent = pin.preset.name + (pin.direct ? ' (pinned)' : ' from ' + pin.label);
      scope.title += ' - ' + info.textContent;
      scope.appendChild(info);
    }
    titleWrap.appendChild(title);
    titleWrap.appendChild(scope);
    header.appendChild(titleWrap);

    const flatBtn = makeEl('button', [
      'eq-quick-flat',
      flat ? 'is-flat' : '',
    ], {
      type: 'button',
      role: 'menuitem',
      tabindex: '-1',
      'aria-label': flat ? 'Equalizer is flat' : 'Reset equalizer to flat',
    });
    flatBtn.dataset.eqQuickAct = 'reset';
    flatBtn.textContent = 'Flat';
    if (flat) {
      flatBtn.setAttribute('aria-disabled', 'true');
      flatBtn.setAttribute('aria-current', 'true');
    }
    if (target) {
      if (pin?.direct || (currentTarget && hasStationEqPin(currentTarget, pins, eq))) {
        const clear = makeEl('button', ['eq-quick-flat'], { type: 'button', role: 'menuitem', tabindex: '-1' });
        clear.textContent = 'Clear EQ pin';
        clear.addEventListener('click', () => pinPreset(target, ''));
        state.items.push(clear);
        header.appendChild(clear);
      }
    } else {
      flatBtn.addEventListener('click', resetToFlat);
      enablePresetDrag(flatBtn, 'flat', menu);
      state.items.push(flatBtn);
      header.appendChild(flatBtn);
    }
    menu.appendChild(header);

    menu.appendChild(makeEl('div', ['eq-quick-sep'], { role: 'separator' }));

    // Preset list: custom presets first, then built-in presets unless hidden.
    // Built-in 'flat' is omitted because Flat is always in the header pill.
    const list = makeEl('div', ['eq-quick-list'], { role: 'none' });
    if (target?.section && target.kind !== 'section') {
      const section = sectionTarget(target.section);
      const all = makeEl('button', ['eq-quick-item'], { type: 'button', role: 'menuitem', tabindex: '-1' });
      all.textContent = 'Pin to all ' + section.type + '...';
      all.addEventListener('click', () => openEqQuickMenu(trigger, { target: section }));
      state.items.push(all);
      list.appendChild(all);
    }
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
        if (!target && entry.id === 'flat') continue;
        list.appendChild(makePresetButton(entry.id, entry.name, ctx.activePresetId === entry.id));
      }
    }
    menu.appendChild(list);

    placeMenu(menu, trigger);
  }

  const onOutsidePointerDown = (event) => {
    const clicked = event.target;
    if (nodeInside(menu, clicked) || nodeInside(trigger, clicked)
        || clicked?.closest?.('#video-dock-pos-btn')) return;
    closeEqQuickMenu();
    if (target) {
      const doc = trigger.ownerDocument;
      setTimeout(() => {
        if (!activeMenu && doc?.activeElement === doc?.body && trigger.isConnected) trigger.focus();
      }, 0);
    }
  };

  const onKeyDown = (event) => {
    if (activeMenu !== state) return;
    if (draggedPreset) {
      if (event.key === 'Escape') {
        event.stopPropagation?.();
        finishPresetDrag(menu);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      closeEqQuickMenu({ restoreFocus: true });
      return;
    }
    if (event.key === 'Tab') {
      closeEqQuickMenu({ restoreFocus: true });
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

  const capture = { capture: true };
  const win = document.defaultView || globalThis.window;
  const endDrag = () => finishPresetDrag(menu);
  let dropTimer;
  // Capture drops outside our zones too. Let the target read the local ID
  // before cleanup, even when WebView2 runs microtasks between listeners.
  const onDrop = () => {
    if (draggedPreset) dropTimer = setTimeout(endDrag, 0);
  };
  const onPointerMove = event => {
    if (draggedPreset && event.buttons === 0) endDrag();
  };
  const onWindowDismiss = () => {
    if (!draggedPreset) closeEqQuickMenu({ restoreFocus: false });
  };
  const onBlur = () => draggedPreset ? endDrag() : onWindowDismiss();
  const onResize = () => {
    if (activeMenu !== state) return;
    if (trigger.isConnected !== false && (target || document.getElementById('app')?.classList.contains('is-mpv'))) placeMenu(menu, trigger);
    else onWindowDismiss();
  };
  const onScroll = (event) => {
    if (nodeInside(menu, event.target)) return;
    const rect = trigger.getBoundingClientRect?.();
    if (trigger.isConnected === false || (rect && (rect.bottom <= 0 || rect.top >= window.innerHeight))) {
      onWindowDismiss();
    } else placeMenu(menu, trigger);
  };
  const onStateRefresh = () => {
    if (draggedPreset || suppressingRefresh || activeMenu !== state) return;
    const hadFocus = nodeInside(menu, document.activeElement);
    if (trigger.hidden || (target && trigger.isConnected === false)) {
      closeEqQuickMenu();
      if (hadFocus && trigger.hidden) trigger.parentElement?.querySelector('.card-open')?.focus();
      return;
    }
    render();
    if (hadFocus) focusItem('active');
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
    clearTimeout(dropTimer);
    document.removeEventListener?.('pointerdown', onOutsidePointerDown, capture);
    document.removeEventListener?.('keydown', onKeyDown, capture);
    if (target) document.removeEventListener?.('scroll', onScroll, capture);
    win?.removeEventListener?.('resize', onResize);
    win?.removeEventListener?.('blur', onBlur);
    win?.removeEventListener?.('dragend', endDrag, capture);
    win?.removeEventListener?.('pagehide', endDrag);
    document.removeEventListener?.('drop', onDrop, capture);
    document.removeEventListener?.('pointermove', onPointerMove, capture);
    for (const unsub of unsubscribers) unsub();
  };

  activeMenu = state;
  trigger.setAttribute('aria-expanded', 'true');
  document.body.appendChild(menu);
  render();
  document.addEventListener?.('pointerdown', onOutsidePointerDown, capture);
  document.addEventListener?.('keydown', onKeyDown, capture);
  if (target) document.addEventListener?.('scroll', onScroll, capture);
  win?.addEventListener?.('resize', onResize);
  win?.addEventListener?.('blur', onBlur);
  win?.addEventListener?.('dragend', endDrag, capture);
  win?.addEventListener?.('pagehide', endDrag);
  document.addEventListener?.('drop', onDrop, capture);
  document.addEventListener?.('pointermove', onPointerMove, capture);
  if (enabledItems().length) focusItem(focus);
  else {
    menu.tabIndex = -1;
    menu.focus?.();
  }
  return menu;
}

export function initEqQuickMenu({ button = null, applyEq = playerActions?.applyCurrentEq } = {}) {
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

const presetMime = 'application/x-worldmedia-eq-preset';
let draggedPreset = '';
let hovered = null;
let dropBorder = null;
let dismissPinStatus;

function clearWithUndo(target, pins, eq) {
  const restore = clearEqPin(target, pins, eq);
  if (!restore) return false;
  showPinStatus('Cleared EQ pin from "' + target.name + '"', restore);
  return true;
}

export function clearEqOnContext(event, target) {
  if (!target) return false;
  const pins = loadComputerEqPins();
  const eq = loadEqState();
  const pin = resolveEqPin(target, pins, eq);
  if (!pin && !hasStationEqPin(target, pins, eq)) return false;
  event.preventDefault();
  event.stopPropagation();
  closeEqQuickMenu({ restoreFocus: true });
  if (pin && !pin.direct) showPinStatus('EQ is inherited from ' + pin.label + ' (clear it there)');
  else if (!clearWithUndo(target, pins, eq)) showPinStatus('EQ pin could not be saved.');
  return true;
}

function showPinStatus(text, restore) {
  dismissPinStatus?.();
  const status = makeEl('div', ['favorite-undo-toast', 'eq-pin-status'], { role: 'status' });
  status.id = 'eq-pin-status';
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) {
    status.addEventListener(type, event => event.stopPropagation());
  }
  status.textContent = text;
  status.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
  });
  if (restore) {
    const undo = makeEl('button', ['btn', 'favorite-undo-btn'], { type: 'button' });
    undo.textContent = 'Undo';
    undo.addEventListener('click', event => {
      event.stopPropagation();
      showPinStatus(restore() ? 'Restored EQ pin' : 'EQ pin could not be restored.');
    }, { once: true });
    status.appendChild(undo);
  }
  const stopWatching = watchToastLayer(status, document);
  let timer;
  let remaining = restore ? 5000 : 2800;
  let deadline;
  function dismiss() {
    if (dismissPinStatus !== dismiss) return;
    clearTimeout(timer);
    stopWatching();
    dismissPinStatus = null;
    status.remove();
  }
  function pause() {
    if (timer == null) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(0, deadline - Date.now());
  }
  function resume() {
    if (dismissPinStatus !== dismiss || timer != null) return;
    deadline = Date.now() + remaining;
    timer = setTimeout(dismiss, remaining);
    timer.unref?.();
  }
  if (restore) {
    status.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') pause(); });
    status.addEventListener('focusin', pause);
    status.addEventListener('pointerleave', () => {
      if (!status.contains(document.activeElement)) resume();
    });
    status.addEventListener('focusout', event => {
      if (!status.contains(event.relatedTarget) && !status.matches(':hover')) resume();
    });
  }
  dismissPinStatus = dismiss;
  resume();
}

function highlight(node) {
  if (hovered === node) return;
  hovered?.classList.remove('is-eq-drop-target');
  dropBorder?.remove();
  dropBorder = null;
  hovered = node;
  if (!node) return;
  node.classList.add('is-eq-drop-target');
  if (node.tagName !== 'TR') {
    dropBorder = makeEl('span', ['eq-drop-border'], { 'aria-hidden': 'true' });
    node.append(dropBorder);
  }
}

function finishPresetDrag(menu) {
  if (!draggedPreset || activeMenu?.element !== menu) return;
  draggedPreset = '';
  highlight(null);
  document.documentElement.classList.remove('is-eq-preset-dragging');
  menu.classList.remove('is-dragging-preset');
  emit('eq-drag-end');
  closeEqQuickMenu();
}

function enablePresetDrag(button, id, menu) {
  button.setAttribute('draggable', 'true');
  button.title = 'Drag to an IPTV or radio station, category or type chip, or a Computer author, artist, genre, book, album, video, file or folder';
  button.addEventListener('dragstart', event => {
    if (activeMenu?.element !== menu || event.defaultPrevented) return;
    draggedPreset = id;
    try {
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData(presetMime, id);
    } catch { /* WebView may restrict the transfer. Keep the local ID. */ }
    // Keep the source mounted through dragend, but uncover cards beneath it.
    menu.classList.add('is-dragging-preset');
    document.documentElement.classList.add('is-eq-preset-dragging');
    emit('eq-drag-start');
  });
  button.addEventListener('dragend', () => finishPresetDrag(menu));
}

export function isEqPresetDrag() {
  return Boolean(draggedPreset);
}

export function bindEqDrop(node, getTarget, { assign = assignEqPin } = {}) {
  function syncTarget() {
    if (getTarget()) node.dataset.eqDropZone = 'true';
    else {
      delete node.dataset.eqDropZone;
      if (hovered === node) highlight(null);
    }
  }
  syncTarget();
  function acceptDrag(event) {
    // Chromium can deliver another drag event after Escape or dragend.
    // Only the active player menu can authorize an EQ drop.
    if (!draggedPreset || carriesFiles(event.dataTransfer) || !getTarget()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    highlight(node);
  }
  node.addEventListener('dragenter', acceptDrag);
  node.addEventListener('dragover', acceptDrag);
  node.addEventListener('dragleave', event => {
    if (hovered === node && !nodeInside(node, event.relatedTarget)) highlight(null);
  });
  node.addEventListener('drop', event => {
    if (!draggedPreset || carriesFiles(event.dataTransfer)) return;
    const target = getTarget({ commit: true });
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    highlight(null);
    const id = draggedPreset;
    finishPresetDrag(activeMenu?.element);
    const preset = id && getEqPreset(loadEqState(), id);
    if (!preset) return;
    const ok = assign(target, id);
    const destination = target.description || '"' + target.name + '"';
    showPinStatus(ok ? 'Pinned "' + preset.name + '" to ' + destination : 'EQ pin could not be saved.');
  });
  return syncTarget;
}
