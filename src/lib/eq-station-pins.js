import { assignComputerPins, resolveTargetPin } from './eq-computer-pins.js';
import { getEqPreset, loadEqState, saveEqState, setStationEqPreset } from './eq-store.js';
import { isComputerFavoriteId } from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit, getState } from './state.js';

export function hasStationEqPin(target, pins, eq) {
  return target.kind === 'stations' && target.ids.some(id =>
    Object.hasOwn(isComputerFavoriteId(id) ? pins : eq.assignments, id));
}

// Library targets are snapshots of distinct playable IDs. Computer views
// retain their own inheritance rules for folders, groups and sections.
export function resolveEqPin(target, pins, eq) {
  if (target.kind !== 'stations') return resolveTargetPin(target, pins, eq);
  let shared;
  for (const id of target.ids) {
    const source = isComputerFavoriteId(id) ? pins : eq.assignments;
    if (!Object.hasOwn(source, id) || (shared && source[id] !== shared)) return null;
    shared = source[id];
  }
  const preset = getEqPreset(eq, shared);
  return preset ? { preset, direct: true } : null;
}

export function assignEqPin(target, presetId) {
  if (target.kind !== 'stations') return assignComputerPins([target.id], presetId);
  const eq = loadEqState();
  if (!target.ids.length || (presetId && !getEqPreset(eq, presetId))) return false;
  const online = [];
  const local = [];
  for (const id of new Set(target.ids)) {
    if (isComputerFavoriteId(id)) local.push(id);
    else if (typeof id === 'string' && id && id.length <= 512) online.push(id);
    else return false;
  }
  const stationState = online.length ? setStationEqPreset(eq, online, presetId) : null;
  if (local.length) {
    if (!assignComputerPins(local, presetId, { stationState, notify: false })) return false;
  } else {
    let failed = false;
    saveEqState(stationState, undefined, () => { failed = true; });
    if (failed) return false;
  }
  if (stationState) scheduleProfileHandoff();
  const item = getState().currentItem;
  const affected = item && target.ids.includes(item.id);
  // The player applies the curve (including local MPV handoff) on eq-change.
  emit('eq-change', { source: 'library-pins', immediate: Boolean(affected) });
  if (affected) emit('eq-user-gesture', { item });
  return true;
}
