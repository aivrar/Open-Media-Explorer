import { TOP_TABS, isTabShown } from './top-tabs.js';

export const BUILTIN_TAB_IDS = Object.freeze(Object.keys(TOP_TABS));

export const DEDICATED_TAB_DEFS = Object.freeze({
  movies: Object.freeze({ id: 'movies', label: 'Movies', target: 'computer-surface', kind: 'videos', defaultView: 'showcase' }),
  music: Object.freeze({ id: 'music', label: 'Music', target: 'computer-surface', kind: 'music', defaultView: null }),
  audiobooks: Object.freeze({ id: 'audiobooks', label: 'Audiobooks', target: 'computer-surface', kind: 'audiobooks', defaultView: null }),
  radio: Object.freeze({ id: 'radio', label: 'Radio', target: 'library-surface', source: 'type:radio' }),
  tv: Object.freeze({ id: 'tv', label: 'TV', target: 'library-surface', source: 'type:tv' }),
});

export const ALL_LAYOUT_TAB_IDS = Object.freeze([...BUILTIN_TAB_IDS, ...Object.keys(DEDICATED_TAB_DEFS)]);
export const DEFAULT_LAYOUT_CHROME = Object.freeze({
  showTopbarSleep: true,
  showTopbarSongLog: true,
  showTopbarFullscreen: true,
  showPlayerEq: true,
  showPlayerPicture: true,
  centerPlayerControls: false,
  showRemoveAllFavorites: true,
  showComputerViewSwitchers: true,
  showComputerPersonalStrip: true,
  showComputerExpandLock: true,
  showComputerRescan: true,
  compactTopbar: false,
});

export const DEFAULT_UI_LAYOUT = Object.freeze({
  version: 1, locked: true, customized: false, preset: 'default',
  tabs: BUILTIN_TAB_IDS, chrome: DEFAULT_LAYOUT_CHROME,
});

function preset(label, tabs, chrome, customized = true) {
  return Object.freeze({
    label, customized, tabs: Object.freeze(tabs),
    chrome: Object.freeze({ ...DEFAULT_LAYOUT_CHROME, ...chrome }),
  });
}

export const LAYOUT_PRESETS = Object.freeze({
  default: preset('Default Explorer', BUILTIN_TAB_IDS, {}, false),
  'media-center': preset('Media Center', ['movies', 'music', 'audiobooks', 'radio', 'tv', 'now-playing', 'visualizer'], {
    showComputerViewSwitchers: false, showComputerRescan: false, compactTopbar: true,
  }),
  'local-hifi': preset('Movies & Music', ['movies', 'music', 'audiobooks', 'now-playing', 'visualizer'], {
    showComputerViewSwitchers: false, showComputerExpandLock: false, showComputerRescan: false,
  }),
  'radio-tv': preset('Radio & TV', ['radio', 'tv', 'tuner', 'now-playing', 'visualizer']),
  minimal: preset('Minimal Player', ['library', 'now-playing'], {
    showTopbarSleep: false, showTopbarSongLog: false, showComputerViewSwitchers: false,
    showComputerExpandLock: false, showComputerRescan: false,
  }),
});

export function isDedicatedTab(id) {
  return typeof id === 'string' && Object.hasOwn(DEDICATED_TAB_DEFS, id);
}

export function isValidLayoutTab(id) {
  return ALL_LAYOUT_TAB_IDS.includes(id);
}

export function layoutTabLabel(id) {
  if (isDedicatedTab(id)) return DEDICATED_TAB_DEFS[id].label;
  return BUILTIN_TAB_IDS.includes(id) ? TOP_TABS[id] : '';
}

function validTabs(tabs) {
  const ids = Array.isArray(tabs) ? [...new Set(tabs.filter(isValidLayoutTab))] : [];
  return ids.length ? ids : ['library'];
}

// Editing is session-only. A saved layout, including one from another window,
// always describes the locked result.
export function normalizeUiLayout(raw) {
  if (raw?.customized !== true || (raw.version != null && raw.version !== 1)) {
    return { ...DEFAULT_UI_LAYOUT, tabs: [...BUILTIN_TAB_IDS], chrome: { ...DEFAULT_LAYOUT_CHROME } };
  }
  const tabs = validTabs(raw.tabs);
  const chrome = { ...DEFAULT_LAYOUT_CHROME };
  for (const key of Object.keys(chrome)) {
    if (typeof raw.chrome?.[key] === 'boolean') chrome[key] = raw.chrome[key];
  }
  const candidate = typeof raw.preset === 'string' && Object.hasOwn(LAYOUT_PRESETS, raw.preset)
    ? LAYOUT_PRESETS[raw.preset] : null;
  const matches = candidate?.customized && candidate.tabs.length === tabs.length
    && tabs.every((id, i) => candidate.tabs[i] === id)
    && Object.keys(chrome).every(key => chrome[key] === candidate.chrome[key]);
  return { ...DEFAULT_UI_LAYOUT, customized: true, preset: matches ? raw.preset : 'custom', tabs, chrome };
}

export function applyLayoutPreset(presetId, currentLayout) {
  if (typeof presetId !== 'string' || !Object.hasOwn(LAYOUT_PRESETS, presetId)) return normalizeUiLayout(currentLayout);
  return normalizeUiLayout({ ...LAYOUT_PRESETS[presetId], preset: presetId });
}

export function activeTopTabs(settings) {
  const layout = settings?.uiLayout;
  return layout?.customized === true ? validTabs(layout.tabs) : BUILTIN_TAB_IDS.filter(id => isTabShown(id, settings));
}

export function hasLocalMediaTab(settings, band = null) {
  return activeTopTabs(settings).some(id => {
    const tab = DEDICATED_TAB_DEFS[id];
    return id === 'computer' || (tab?.target === 'computer-surface' && (band == null || tab.kind === band));
  });
}

export function availableTabsToAdd(settings) {
  const shown = activeTopTabs(settings);
  return ALL_LAYOUT_TAB_IDS.filter(id => !shown.includes(id));
}

// Keep the classic surface when available. A missing match is a temporary
// visit to that surface, without adding it back to the user's layout.
export function mediaDestination(settings, surface, dedicated) {
  const tabs = activeTopTabs(settings);
  return !tabs.includes(surface) && tabs.includes(dedicated) ? dedicated : surface;
}
