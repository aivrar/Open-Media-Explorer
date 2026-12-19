import { assignComputerPins, resolveTargetPin } from './eq-computer-pins.js';
import { getEqPreset, loadComputerEqPins, loadEqState, saveComputerEqPins, saveEqState, setStationEqPreset } from './eq-store.js';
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

// Keep only direct pins. Never restore a whole store over later unrelated edits.
export function clearEqPin(target, pins = loadComputerEqPins(), eq = loadEqState()) {
  const ids = target.kind === 'stations' ? target.ids : [target.id];
  const stationPins = new Map();
  const computerPins = new Map();
  for (const id of ids) {
    if (isComputerFavoriteId(id)) {
      if (Object.hasOwn(pins, id)) computerPins.set(id, pins[id]);
    } else if (Object.hasOwn(eq.assignments, id)) stationPins.set(id, eq.assignments[id]);
  }
  const directIds = [...stationPins.keys(), ...computerPins.keys()];
  if (!directIds.length) return null;
  const direct = target.kind === 'stations' ? { ...target, ids: directIds } : target;
  if (!assignEqPin(direct, '')) return null;
  if (target.kind !== 'stations') {
    const { id } = target;
    return () => !Object.hasOwn(loadComputerEqPins(), id) && assignComputerPins([id], computerPins.get(id));
  }
  return () => {
    const state = loadEqState();
    const presets = new Set([...stationPins.values(), ...computerPins.values()]);
    for (const id of presets) if (!getEqPreset(state, id)) return false;
    const local = [...computerPins.keys()];
    const device = loadComputerEqPins();
    if (local.some(id => Object.hasOwn(device, id))
        || [...stationPins.keys()].some(id => Object.hasOwn(state.assignments, id))) return false;
    try {
      if (stationPins.size) {
        const assignments = { ...state.assignments, ...Object.fromEntries(stationPins) };
        const update = local.length ? { ids: local, presetId: computerPins } : undefined;
        saveEqState({ ...state, assignments }, undefined, error => { throw error; }, update);
      } else saveComputerEqPins(local, computerPins);
    } catch {
      return false;
    }
    return notifyPins(directIds, stationPins.size > 0);
  };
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
  return notifyPins(target.ids, stationState);
}

function notifyPins(ids, portable) {
  if (portable) scheduleProfileHandoff();
  const item = getState().currentItem;
  const affected = item && ids.includes(item.id);
  // The player applies the curve (including local MPV handoff) on eq-change.
  emit('eq-change', { source: 'library-pins', immediate: Boolean(affected) });
  if (affected) emit('eq-user-gesture', { item });
  return true;
}
