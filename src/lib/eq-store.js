import { cloneEqCurve, DE_ESSER_DEFAULT_HZ, DEFAULT_EQ_PASS_SLOPE, EQ_DEFAULT_Q, normalizeEqCurve } from './eq-curve.js';
import { BUILT_IN_EQ_PRESETS, customEqPresetKey } from './eq-presets.js';
import { checkProfileStorageBudget, EQ_EXTRA_STORAGE_KEY, EQ_STORAGE_KEY, isComputerFavoriteId } from './profile-storage.js';

export * from './eq-curve.js';

// Device-only. These IDs may contain disk paths and book titles. Keep them
// outside both the EQ profile and the profile transfer allowlist.
export const COMPUTER_EQ_KEY = 'worldmedia.eqcomputerpins.v1';
let pinCache;
export function loadComputerEqPins(storage) {
  try {
    const raw = resolveStorage(storage)?.getItem(COMPUTER_EQ_KEY);
    if (pinCache && raw === pinCache.raw) return pinCache.pins;
    const data = JSON.parse(raw || '{}');
    const entries = data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data) : [];
    const pins = Object.freeze(Object.fromEntries(entries.filter(([id, value]) =>
      isComputerFavoriteId(id) && typeof value === 'string' && value)));
    pinCache = { raw, pins };
    return pins;
  } catch {
    return {};
  }
}

export function saveComputerEqPins(ids, presetId, storage) {
  const target = resolveStorage(storage);
  const value = computerPinValue(loadComputerEqPins(target), ids, presetId);
  if (value) target.setItem(COMPUTER_EQ_KEY, value);
  else target.removeItem(COMPUTER_EQ_KEY);
}

function computerPinValue(previous, ids, preset) {
  const pins = { ...previous };
  for (const id of ids) {
    if (!isComputerFavoriteId(id)) continue;
    const presetId = preset instanceof Map ? preset.get(id) : preset;
    if (presetId) pins[id] = presetId;
    else delete pins[id];
  }
  return Object.keys(pins).length ? JSON.stringify(pins) : null;
}

export const EQ_VERSION = 1;
export const MAX_EQ_PRESET_NAME = 80;
export { EQ_EXTRA_STORAGE_KEY, EQ_STORAGE_KEY } from './profile-storage.js';

/** True when the curve changes the sound at all (preamp, any band, pass filter or de-esser active). */
export function eqCurveHasGain(curve) {
  if (!curve || typeof curve !== 'object') return false;
  const hpf = Number(curve.highPassHz);
  const lpf = Number(curve.lowPassHz);
  return Math.abs(Number(curve.preamp) || 0) > 0.01
    || Number(curve.deEsser) > 0
    || (Number.isFinite(hpf) && hpf > 0)
    || (Number.isFinite(lpf) && lpf > 0)
    || Array.isArray(curve.bands) && curve.bands.some((value) => Math.abs(Number(value) || 0) > 0.01);
}

/** True when the curve has gain and is not bypassed. */
export function isEqCurveActive(curve) {
  return eqCurveHasGain(curve) && curve.bypassed !== true;
}

/** Bypass only means something on a curve with gain; a flat curve is just flat. */
export function isEqCurveBypassed(curve) {
  return eqCurveHasGain(curve) && curve.bypassed === true;
}

/** True when all sound controls and the de-esser frequency are at their flat defaults. */
export function isEqCurveFlat(value) {
  if (!value || typeof value !== 'object') return true;
  if (eqCurveHasGain(value)) return false;
  if (value.deEsserFreq != null && Number(value.deEsserFreq) !== DE_ESSER_DEFAULT_HZ) return false;
  if (Array.isArray(value.q) && value.q.some((v, index) => (
    Math.abs((Number(v) || EQ_DEFAULT_Q[index]) - EQ_DEFAULT_Q[index]) > 0.004
  ))) return false;
  return true;
}

function defineOwn(target, key, value) {
  Object.defineProperty(target, key, {
    value, enumerable: true, configurable: true, writable: true,
  });
}

function isSafeCustomPresetKey(key) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(key)
    && !Object.prototype.hasOwnProperty.call(Object.prototype, key);
}

export function freshEqState() {
  return {
    version: EQ_VERSION,
    global: normalizeEqCurve(null),
    favorites: {},
    customPresets: {},
    assignments: {},
    hideBuiltInPresets: false,
  };
}

export function normalizeEqState(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const version = Number.isInteger(source.version) && source.version > 0 ? source.version : EQ_VERSION;
  const favorites = {};
  const customPresets = {};
  if (source.customPresets && typeof source.customPresets === 'object' && !Array.isArray(source.customPresets)) {
    for (const [presetId, preset] of Object.entries(source.customPresets)) {
      if (!isSafeCustomPresetKey(presetId) || !preset || typeof preset !== 'object') continue;
      defineOwn(customPresets, presetId, {
        ...normalizeEqCurve(preset),
        name: typeof preset.name === 'string' && preset.name.trim()
          ? truncateEqPresetName(preset.name.trim(), MAX_EQ_PRESET_NAME)
          : 'Custom preset',
      });
    }
  }
  function presetExists(id) {
    if (typeof id !== 'string') return false;
    const key = customEqPresetKey(id);
    return builtIns.has(id) || Boolean(key && Object.hasOwn(customPresets, key));
  }
  if (source.favorites && typeof source.favorites === 'object' && !Array.isArray(source.favorites)) {
    for (const [itemId, curve] of Object.entries(source.favorites)) {
      if (!canSaveFavoriteEq(itemId, true) || !curve || typeof curve !== 'object') continue;
      const saved = normalizeEqCurve(curve);
      if (curve.useMain === true) {
        saved.useMain = true;
        if (presetExists(curve.parkedPreset)) saved.parkedPreset = curve.parkedPreset;
      }
      defineOwn(favorites, itemId, saved);
    }
  }
  const assignments = {};
  const savedAssignments = source.assignments;
  if (savedAssignments && typeof savedAssignments === 'object' && !Array.isArray(savedAssignments)) {
    for (const [itemId, presetId] of Object.entries(savedAssignments)) {
      if (!itemId || isComputerFavoriteId(itemId) || itemId.length > 512 || typeof presetId !== 'string') continue;
      if (presetExists(presetId)) defineOwn(assignments, itemId, presetId);
    }
  }
  const hideBuiltInPresets = source.hideBuiltInPresets === true;
  return {
    ...source,
    version,
    global: normalizeEqCurve(source.global),
    favorites,
    customPresets,
    assignments,
    hideBuiltInPresets,
  };
}

const builtIns = new Map(BUILT_IN_EQ_PRESETS.map((preset) => [preset.id, preset]));

export function getEqPreset(state, id) {
  const builtIn = builtIns.get(id);
  if (builtIn) return builtIn;
  const key = customEqPresetKey(id);
  if (!key || !Object.hasOwn(state.customPresets, key)) return null;
  const { name, ...curve } = state.customPresets[key];
  return { id, name, curve: { ...curve, presetId: id } };
}

export function isEqStation(item) {
  return item?.type === 'radio' || item?.type === 'tv';
}

export function canSaveFavoriteEq(itemId, favorited) {
  return Boolean(favorited && itemId && !isComputerFavoriteId(itemId) && itemId.length <= 512);
}

export function hasFavoriteEq(state, itemId, favorited) {
  return canSaveFavoriteEq(itemId, favorited) && Object.hasOwn(state.favorites, itemId)
    && state.favorites[itemId].useMain !== true;
}

export function getEffectiveEq(eqState, itemId, favorited = false) {
  const state = normalizeEqState(eqState);
  if (itemId && Object.hasOwn(state.assignments, itemId)) {
    const { curve } = getEqPreset(state, state.assignments[itemId]);
    return cloneEqCurve({ ...curve, bypassed: state.global.bypassed });
  }
  return cloneEqCurve(hasFavoriteEq(state, itemId, favorited) ? state.favorites[itemId] : state.global);
}

export function setStationEqPreset(eqState, itemIds, presetId = '') {
  const state = normalizeEqState(eqState);
  if (presetId && !getEqPreset(state, presetId)) return state;
  for (const itemId of itemIds) {
    if (typeof itemId !== 'string' || !itemId || isComputerFavoriteId(itemId) || itemId.length > 512) continue;
    if (Object.hasOwn(state.favorites, itemId)) delete state.favorites[itemId].parkedPreset;
    if (presetId) defineOwn(state.assignments, itemId, presetId);
    else delete state.assignments[itemId];
  }
  return state;
}

export function addFavoriteEq(eqState, itemId, effectiveCurve = null) {
  const state = normalizeEqState(eqState);
  if (!itemId || isComputerFavoriteId(itemId)) return state;
  return {
    ...state,
    favorites: {
      ...state.favorites,
      // This helper represents the non-favorite -> favorite transition. Always
      // replace an orphaned legacy curve with what the listener currently hears.
      [itemId]: cloneEqCurve(effectiveCurve || state.global),
    },
  };
}

/** addFavoriteEq for many items with one copy of the map: each id gets the
 *  same entry addFavoriteEq(state, id, getEffectiveEq(state, id, false)) gives. */
export function addFavoritesEq(eqState, itemIds) {
  const state = normalizeEqState(eqState);
  const favorites = { ...state.favorites };
  for (const itemId of itemIds || []) {
    if (itemId && !isComputerFavoriteId(itemId)) defineOwn(favorites, itemId, cloneEqCurve(state.global));
  }
  return { ...state, favorites };
}

export function removeFavoriteEq(eqState, itemId) {
  const state = normalizeEqState(eqState);
  if (!Object.hasOwn(state.favorites, itemId)) return state;
  const favorites = { ...state.favorites };
  delete favorites[itemId];
  return { ...state, favorites };
}

// Keep the station snapshot with the favorite while Main EQ is selected.
// This also lets favorite removal, undo and ID migration carry it together.
export function setFavoriteEqScope(eqState, itemId, station) {
  const state = normalizeEqState(eqState);
  if (!canSaveFavoriteEq(itemId, true)) return state;
  const assigned = Object.hasOwn(state.assignments, itemId) && state.assignments[itemId];
  const saved = Object.hasOwn(state.favorites, itemId) ? state.favorites[itemId] : null;
  if (station) {
    if (assigned) return state;
    if (!saved) return addFavoriteEq(state, itemId);
    const { useMain, parkedPreset, ...curve } = saved;
    defineOwn(state.favorites, itemId, curve);
    if (useMain && getEqPreset(state, parkedPreset)) defineOwn(state.assignments, itemId, parkedPreset);
  } else if (assigned || hasFavoriteEq(state, itemId, true)) {
    defineOwn(state.favorites, itemId, {
      ...(saved || getEffectiveEq(state, itemId, true)), useMain: true,
      ...(assigned ? { parkedPreset: assigned } : {}),
    });
    delete state.assignments[itemId];
  }
  return state;
}

export function setScopedEq(eqState, itemId, favorited, curve) {
  const state = normalizeEqState(eqState);
  const normalized = cloneEqCurve(curve);
  if (canSaveFavoriteEq(itemId, favorited)) {
    return { ...state, favorites: { ...state.favorites, [itemId]: normalized } };
  }
  return { ...state, global: normalized };
}

export function setEqBypassed(eqState, itemId, favorited, bypassed) {
  const state = normalizeEqState(eqState);
  const stationCurve = !Object.hasOwn(state.assignments, itemId) && hasFavoriteEq(state, itemId, favorited);
  const base = stationCurve ? state.favorites[itemId] : state.global;
  return setScopedEq(state, itemId, stationCurve, { ...base, bypassed });
}

function truncateEqPresetName(name, limit) {
  return name.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}

export function uniqueEqPresetName(name, existingNames = []) {
  const label = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  const trimmed = truncateEqPresetName(label, MAX_EQ_PRESET_NAME);
  if (!trimmed) return '';
  const names = [...BUILT_IN_EQ_PRESETS.map((preset) => preset.name), ...existingNames];
  const taken = new Set(names.map((n) => String(n).trim().replace(/\s+/g, ' ').toLowerCase()));
  if (!taken.has(trimmed.toLowerCase())) return trimmed;
  const base = trimmed.replace(/\s*\(\d+\)$/, '') || trimmed;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = truncateEqPresetName(base, MAX_EQ_PRESET_NAME - suffix.length) + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export function setCustomEqPreset(eqState, presetId, name, curve) {
  const state = normalizeEqState(eqState);
  const key = typeof presetId === 'string' ? presetId.trim() : '';
  if (!isSafeCustomPresetKey(key)) return state;
  const safeName = typeof name === 'string' && name.trim()
    ? truncateEqPresetName(name.trim(), MAX_EQ_PRESET_NAME)
    : 'Custom preset';
  return {
    ...state,
    customPresets: {
      ...state.customPresets,
      [key]: { ...cloneEqCurve(curve), name: safeName },
    },
  };
}

export function removeCustomEqPreset(eqState, presetId) {
  const state = normalizeEqState(eqState);
  const key = typeof presetId === 'string' ? presetId.trim() : '';
  if (!key || !Object.hasOwn(state.customPresets, key)) return state;
  const customPresets = { ...state.customPresets };
  delete customPresets[key];
  return normalizeEqState({ ...state, customPresets });
}

export function setHideBuiltInPresets(eqState, hidden) {
  const state = normalizeEqState(eqState);
  return { ...state, hideBuiltInPresets: Boolean(hidden) };
}

function resolveStorage(storage) {
  return storage || globalThis.localStorage;
}

// The player, overlay and capture bar all read the EQ profile, often several
// times per action. Keep the parsed result keyed by the exact stored strings so
// unchanged storage never pays for JSON.parse + normalize again.
let eqCache = null;

function copyEqState(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function invalidateEqCache() {
  eqCache = null;
}

function parseEqState(primaryRaw, extraRaw) {
  const state = normalizeEqState(primaryRaw ? JSON.parse(primaryRaw) : null);
  let extra;
  try { extra = JSON.parse(extraRaw || 'null'); } catch (_) {}
  if (!extra || typeof extra !== 'object') return state;
  if (Array.isArray(extra.q?.global)) state.global.q = extra.q.global;
  for (const scope of ['favorites', 'customPresets']) {
    for (const [key, q] of Object.entries(extra.q?.[scope] || {})) {
      if (Array.isArray(q) && Object.hasOwn(state[scope], key)) state[scope][key].q = q;
    }
  }
  return normalizeEqState({ ...state, assignments: extra.assignments ?? state.assignments });
}

export function loadEqState(storage) {
  try {
    const target = resolveStorage(storage);
    const primaryRaw = target?.getItem(EQ_STORAGE_KEY) ?? null;
    const extraRaw = target?.getItem(EQ_EXTRA_STORAGE_KEY) ?? null;
    if (eqCache && eqCache.target === target
      && eqCache.primaryRaw === primaryRaw && eqCache.extraRaw === extraRaw) {
      // Callers mutate what they get back; hand out a copy, never the cache.
      return copyEqState(eqCache.state);
    }
    const state = parseEqState(primaryRaw, extraRaw);
    eqCache = { target, primaryRaw, extraRaw, state: copyEqState(state) };
    return state;
  } catch (_) {
    invalidateEqCache();
    return freshEqState();
  }
}

function compactCurve(curve) {
  const out = { ...curve };
  if (!out.deEsser) delete out.deEsser;
  if (out.deEsserFreq === DE_ESSER_DEFAULT_HZ) delete out.deEsserFreq;
  if (!out.highPassHz) delete out.highPassHz;
  if (!out.lowPassHz) delete out.lowPassHz;
  if (out.passSlope === DEFAULT_EQ_PASS_SLOPE) delete out.passSlope;
  return out;
}

/** Keep advanced settings and station assignments in the extra profile. */
export function eqStorageEntries(eqState) {
  const { assignments, ...legacy } = normalizeEqState(eqState);
  if (!legacy.hideBuiltInPresets) delete legacy.hideBuiltInPresets;
  const q = {};
  const { q: globalQ, ...global } = legacy.global;
  legacy.global = compactCurve(global);
  const changed = (values) => values.some((value, index) => value !== EQ_DEFAULT_Q[index]);
  if (changed(globalQ)) q.global = globalQ;
  for (const scope of ['favorites', 'customPresets']) {
    const widths = {};
    for (const [key, { q: values, ...curve }] of Object.entries(legacy[scope])) {
      defineOwn(legacy[scope], key, compactCurve(curve));
      if (changed(values)) defineOwn(widths, key, values);
    }
    if (Object.keys(widths).length) q[scope] = widths;
  }
  const hasExtra = Object.keys(assignments).length || Object.keys(q).length;
  return [
    [EQ_STORAGE_KEY, JSON.stringify(legacy)],
    [EQ_EXTRA_STORAGE_KEY, hasExtra ? JSON.stringify({ assignments, q }) : null],
  ];
}

export function saveEqState(eqState, storage, onError, computerUpdate) {
  invalidateEqCache();
  const normalized = normalizeEqState(eqState);
  const written = [];
  let target;
  try {
    target = resolveStorage(storage);
    if (!target) throw new Error('Saved EQ storage is unavailable.');
    const writes = eqStorageEntries(normalized);
    checkProfileStorageBudget(target, writes);
    // Prune only when committing the updated preset library. Include the
    // device write in rollback, never in eqStorageEntries or profile size.
    const pins = loadComputerEqPins(target);
    const kept = Object.entries(pins).filter(([, id]) => getEqPreset(normalized, id));
    if (computerUpdate || kept.length !== Object.keys(pins).length) {
      const { ids = [], presetId } = computerUpdate || {};
      writes.push([COMPUTER_EQ_KEY, computerPinValue(Object.fromEntries(kept), ids, presetId)]);
    }
    for (const [key, value] of writes) {
      const previous = target.getItem(key);
      if (previous === value) continue;
      if (value == null) target.removeItem(key);
      else target.setItem(key, value);
      written.push([key, previous]);
    }
  } catch (error) {
    for (const [key, previous] of written.reverse()) {
      try {
        if (previous == null) target.removeItem(key);
        else target.setItem(key, previous);
      } catch (_) {}
    }
    onError?.(error);
  }
  return normalized;
}

export function persistFavoriteEq(itemId, effectiveCurve = null, storage) {
  return saveEqState(addFavoriteEq(loadEqState(storage), itemId, effectiveCurve), storage);
}

export function deleteFavoriteEq(itemId, storage) {
  return saveEqState(removeFavoriteEq(loadEqState(storage), itemId), storage);
}

export function clearEqState(storage) {
  invalidateEqCache();
  for (const key of [EQ_STORAGE_KEY, EQ_EXTRA_STORAGE_KEY, COMPUTER_EQ_KEY]) {
    try { resolveStorage(storage)?.removeItem(key); } catch (_) {}
  }
}
