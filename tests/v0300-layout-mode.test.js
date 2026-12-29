import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMediaDom } from './helpers/fake-dom.js';
import { TOP_TABS } from '../src/lib/top-tabs.js';
import {
  ALL_LAYOUT_TAB_IDS, BUILTIN_TAB_IDS, DEDICATED_TAB_DEFS, DEFAULT_LAYOUT_CHROME, DEFAULT_UI_LAYOUT,
  LAYOUT_PRESETS, activeTopTabs, applyLayoutPreset, availableTabsToAdd, isDedicatedTab, isValidLayoutTab,
  hasLocalMediaTab, layoutTabLabel, normalizeUiLayout,
} from '../src/lib/layout-config.js';
import { applyLayoutDocumentState, syncLayoutTopbar } from '../src/lib/layout-topbar.js';
import { createLayoutEditor } from '../src/lib/layout-editor.js';
import { computerDestination, locateLabel, stationDestination } from '../src/lib/player-locate.js';
import { clearCache, getState, initState, normalizeSettings, saveSettings, setMode, STORAGE_KEYS, subscribe } from '../src/lib/state.js';
import { EXTRA_SETTINGS_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { bindAppearanceTab, renderAppearanceTabHtml } from '../src/lib/settings/tabs/appearance.js';
import { visibleBands } from '../src/modes/tuner-media.js';
import { mixedFavoriteStops } from '../src/modes/tuner.js';

const dedicated = ['movies', 'music', 'audiobooks', 'radio', 'tv'];
const custom = (...tabs) => normalizeUiLayout({ customized: true, tabs });
const presets = {
  default: [Object.keys(TOP_TABS), {}],
  'media-center': [[...dedicated, 'now-playing', 'visualizer'], {
    showComputerViewSwitchers: false, showComputerRescan: false, compactTopbar: true,
  }],
  'local-hifi': [['movies', 'music', 'audiobooks', 'now-playing', 'visualizer'], {
    showComputerViewSwitchers: false, showComputerExpandLock: false, showComputerRescan: false,
  }],
  'radio-tv': [['radio', 'tv', 'tuner', 'now-playing', 'visualizer'], {}],
  minimal: [['library', 'now-playing'], {
    showTopbarSleep: false, showTopbarSongLog: false, showComputerViewSwitchers: false,
    showComputerExpandLock: false, showComputerRescan: false,
  }],
};

test('only the seven built-ins and five dedicated tabs can reach a renderer', () => {
  assert.deepEqual(BUILTIN_TAB_IDS, Object.keys(TOP_TABS));
  assert.deepEqual(ALL_LAYOUT_TAB_IDS, [...BUILTIN_TAB_IDS, ...dedicated]);
  assert.deepEqual(dedicated.map(layoutTabLabel), ['Movies', 'Music', 'Audiobooks', 'Radio', 'TV']);
  assert.deepEqual(dedicated.map(id => DEDICATED_TAB_DEFS[id].kind || DEDICATED_TAB_DEFS[id].source),
    ['videos', 'music', 'audiobooks', 'type:radio', 'type:tv']);
  assert.equal(DEDICATED_TAB_DEFS.movies.defaultView, 'showcase');
  assert.ok(dedicated.every(isDedicatedTab));
  for (const value of ['__proto__', 'constructor', 'grid', 'discovery', ['tv'], null, {}, 42]) {
    assert.equal(isValidLayoutTab(value), false);
    assert.equal(isDedicatedTab(value), false);
    assert.equal(layoutTabLabel(value), '');
  }
});

test('normalization rejects bad versions, removes duplicates, limits chrome and always restores a locked layout', () => {
  for (const raw of [null, undefined, [], 0, 'movies', {}, { customized: 'true' }, { customized: true, version: 77 }]) {
    assert.deepEqual(normalizeUiLayout(raw), DEFAULT_UI_LAYOUT);
  }
  const dirty = { customized: true, locked: false, tabs: ['tv', 'tv', 'grid', null, 'movies'], preset: 'minimal',
    chrome: { showTopbarSleep: false, showComputerPersonalStrip: 0, compactTopbar: 'yes', other: true } };
  const layout = normalizeUiLayout(dirty);
  assert.deepEqual(layout.tabs, ['tv', 'movies']);
  assert.equal(layout.locked, true);
  assert.equal(layout.preset, 'custom');
  assert.deepEqual(layout.chrome, { ...DEFAULT_LAYOUT_CHROME, showTopbarSleep: false });
  assert.deepEqual(normalizeUiLayout(layout), layout);
  for (const tabs of [null, [], ['grid'], ['__proto__'], 'tv']) {
    assert.deepEqual(activeTopTabs({ uiLayout: { customized: true, tabs } }), ['library']);
  }
  assert.deepEqual(applyLayoutPreset('constructor', layout), layout);
});

test('each named preset supplies a fresh copy of its complete tabs and chrome', () => {
  assert.deepEqual(Object.keys(LAYOUT_PRESETS), Object.keys(presets));
  for (const [id, [tabs, chrome]] of Object.entries(presets)) {
    const expected = { ...DEFAULT_UI_LAYOUT, customized: id !== 'default', preset: id, tabs,
      chrome: { ...DEFAULT_LAYOUT_CHROME, ...chrome } };
    const layout = applyLayoutPreset(id, custom('tv'));
    assert.deepEqual(layout, expected);
    layout.tabs.length = 0;
    layout.chrome.compactTopbar = !layout.chrome.compactTopbar;
    assert.deepEqual(applyLayoutPreset(id), expected);
  }
});

test('legacy visibility keeps Library pinned until a layout is customized', () => {
  const settings = { tabsShown: { computer: false, library: false } };
  assert.deepEqual(activeTopTabs(settings), BUILTIN_TAB_IDS.filter(id => id !== 'computer'));
  assert.deepEqual(availableTabsToAdd(settings), ['computer', ...dedicated]);
  settings.uiLayout = custom('tv', 'computer');
  assert.deepEqual(activeTopTabs(settings), ['tv', 'computer']);
  assert.deepEqual(availableTabsToAdd(settings), ALL_LAYOUT_TAB_IDS.filter(id => !['tv', 'computer'].includes(id)));
});

test('Tuner shows exactly the local bands provided by the layout and retains playable Computer favorites', () => {
  const items = [
    { id: 'song', kind: 'audio', title: 'Track', duration: 120 },
    { id: 'movie', kind: 'video', title: 'Film' },
    { id: 'book', kind: 'audio', ext: 'm4b', title: 'Book', duration: 3600 },
  ];
  const favorite = { id: 'computer:song', title: 'Track', source: 'computer', type: 'audio' };
  for (const [tabs, bands] of [
    [['computer'], ['music', 'videos', 'audiobooks']], [['movies'], ['videos']], [['music'], ['music']],
    [['audiobooks'], ['audiobooks']], [['music', 'movies'], ['music', 'videos']], [['radio', 'tv'], []],
  ]) {
    const settings = normalizeSettings({ uiLayout: custom('tuner', ...tabs) });
    assert.equal(hasLocalMediaTab(settings), bands.length > 0);
    assert.deepEqual(visibleBands(items, settings), ['radio', 'tv', ...bands]);
    assert.deepEqual(visibleBands([], settings), ['radio', 'tv']);
    const stops = mixedFavoriteStops([favorite], { settings, computerItems: items });
    assert.deepEqual(stops.flatMap(stop => stop.entries), bands.length ? [items[0]] : []);
  }
  assert.equal(hasLocalMediaTab({ tabsShown: { computer: false } }), false);
});

async function profile(t) {
  const env = createMediaDom(t);
  const old = { ...getState() };
  t.after(() => Object.assign(getState(), old));
  await initState();
  setMode('library');
  return env;
}

test('a refused layout write rolls back both existing and absent primary settings', async t => {
  const { storage } = await profile(t);
  const write = localStorage.setItem.bind(localStorage);
  const before = getState().settings;
  t.mock.method(localStorage, 'setItem', (key, value) => {
    if (key === EXTRA_SETTINGS_STORAGE_KEY) throw new DOMException('Full', 'QuotaExceededError');
    write(key, value);
  });
  t.mock.method(console, 'warn', () => {});
  for (const prior of [null, JSON.stringify({ theme: 'dark' })]) {
    if (prior) storage.set(STORAGE_KEYS.settings, prior);
    assert.equal(saveSettings({ uiLayout: applyLayoutPreset('minimal') }), false);
    assert.equal(localStorage.getItem(STORAGE_KEYS.settings), prior);
    assert.equal(storage.has(EXTRA_SETTINGS_STORAGE_KEY), false);
    assert.deepEqual(getState().settings.uiLayout, before.uiLayout);
  }
});

test('extra storage and profile handoff retain every launch choice, tabs and chrome without saving edit mode', async t => {
  const { storage } = await profile(t);
  assert.equal(EXTRA_SETTINGS_STORAGE_KEY, 'worldmedia.settings-extra.v1');
  for (const id of ALL_LAYOUT_TAB_IDS) {
    const uiLayout = custom(...ALL_LAYOUT_TAB_IDS);
    saveSettings({ uiLayout: { ...uiLayout, locked: false }, defaultMode: id, nowPlayingSurprise: true });
    setMode(id);
    assert.equal(getState().mode, id);
    assert.equal(Object.hasOwn(JSON.parse(storage.get(STORAGE_KEYS.settings)), 'uiLayout'), false);
    const values = captureProfileStorage(localStorage);
    const extra = JSON.parse(values[EXTRA_SETTINGS_STORAGE_KEY]);
    assert.deepEqual(extra.uiLayout, uiLayout);
    assert.equal(extra.nowPlayingSurprise, true);
    storage.clear();
    assert.equal(restoreProfileStorageValues(values, localStorage), true);
    await initState();
    assert.deepEqual(getState().settings.uiLayout, uiLayout);
    assert.equal(getState().settings.defaultMode, id);
  }
  saveSettings({ uiLayout: custom('music', 'tuner'), defaultMode: 'movies' });
  assert.equal(getState().settings.defaultMode, 'music');
  for (const id of ['grid', 'discovery']) {
    setMode(id);
    assert.equal(getState().mode, 'library');
    assert.equal(normalizeSettings({ defaultMode: id }).defaultMode, 'library');
  }
  await clearCache();
  assert.deepEqual(getState().settings.uiLayout, DEFAULT_UI_LAYOUT);
  assert.equal(storage.has(EXTRA_SETTINGS_STORAGE_KEY), false);
});

test('built-in toggles round-trip in custom order and cannot remove the only tab', async t => {
  await profile(t);
  saveSettings({ uiLayout: applyLayoutPreset('radio-tv') });
  const current = () => getState().settings;
  assert.equal(current().tabsShown.library, false);
  assert.equal(current().tabsShown.tuner, true);
  saveSettings({ tabsShown: { tuner: false, browser: true } });
  assert.deepEqual(current().uiLayout.tabs, ['radio', 'tv', 'now-playing', 'visualizer', 'browser']);
  assert.equal(current().uiLayout.preset, 'custom');
  saveSettings({ tabsShown: { ...current().tabsShown, library: true } });
  await initState();
  assert.deepEqual(current().uiLayout.tabs, ['radio', 'tv', 'now-playing', 'visualizer', 'browser', 'library']);
  saveSettings({ uiLayout: custom('about') });
  saveSettings({ tabsShown: { about: false } });
  assert.deepEqual(current().uiLayout.tabs, ['about']);
  assert.equal(current().tabsShown.about, true);
  saveSettings({ uiLayout: applyLayoutPreset('default') });
  assert.deepEqual(current().uiLayout, DEFAULT_UI_LAYOUT);
  assert.ok(Object.values(current().tabsShown).every(Boolean));
});

test('a launch preference can opt into a visible built-in while keeping a classic strip and hidden tabs', async t => {
  await profile(t);
  saveSettings({ tabsShown: { browser: false } });
  saveSettings({ defaultMode: 'now-playing' });
  await initState();
  assert.equal(getState().settings.defaultMode, 'now-playing');
  assert.equal(getState().settings.tabsShown.browser, false);
  saveSettings({ defaultMode: 'browser' });
  assert.equal(getState().settings.defaultMode, 'library');
});

test('classic launch preferences survive hiding, saving, restarting and re-enabling the tab', async t => {
  const { doc } = await profile(t);
  const { nav } = makeNav(doc);
  for (const id of ['tuner', 'computer', 'about']) {
    saveSettings({ uiLayout: applyLayoutPreset('default'), defaultMode: id });
    saveSettings({ tabsShown: { [id]: false } });
    assert.equal(getState().settings.defaultMode, id);
    saveSettings({ defaultMode: id });
    await initState();
    const hidden = getState().settings;
    assert.equal(hidden.defaultMode, id);
    assert.equal(syncLayoutTopbar(nav, hidden, hidden.defaultMode, { doc }), 'library');
    saveSettings({ tabsShown: { [id]: true } });
    await initState();
    const shown = getState().settings;
    assert.equal(syncLayoutTopbar(nav, shown, shown.defaultMode, { doc }), id);
  }
});

test('corrupt or concurrently replaced extra settings never break a subsequent tab toggle', async t => {
  const { storage } = await profile(t);
  storage.set(EXTRA_SETTINGS_STORAGE_KEY, '{broken');
  await initState();
  assert.deepEqual(getState().settings.uiLayout, DEFAULT_UI_LAYOUT);
  storage.set(EXTRA_SETTINGS_STORAGE_KEY, JSON.stringify({ uiLayout: { customized: true, tabs: 7 }, other: 42 }));
  saveSettings({ tabsShown: { music: true, about: true } });
  assert.deepEqual(getState().settings.uiLayout.tabs, ['library', 'about']);
  assert.equal(JSON.parse(storage.get(EXTRA_SETTINGS_STORAGE_KEY)).other, 42);
});

test('locate prefers classic surfaces, then a matching dedicated tab, then a temporary classic visit', () => {
  const media = { uiLayout: applyLayoutPreset('media-center') };
  const both = { uiLayout: custom(...ALL_LAYOUT_TAB_IDS) };
  const neither = { uiLayout: custom('now-playing') };
  for (const [entry, target] of [
    [{ kind: 'audio', genre: 'Audiobook' }, 'audiobooks'], [{ kind: 'audio', ext: 'M4B' }, 'audiobooks'],
    [{ type: 'audio', _extra: { computer: { kind: 'Audiobook' } } }, 'audiobooks'],
    [{ kind: 'audio', genre: 'Audiobook', duration: 1 }, 'music'], [{ kind: 'audio' }, 'music'],
    [{ type: 'video' }, 'movies'], [{ kind: 'video' }, 'movies'],
  ]) {
    assert.equal(computerDestination(media, entry), target);
    for (const settings of [both, neither]) assert.equal(computerDestination(settings, entry), 'computer');
  }
  for (const type of ['radio', 'tv']) {
    assert.equal(stationDestination(media, { type }), type);
    for (const settings of [both, neither]) assert.equal(stationDestination(settings, { type }), 'library');
  }
  assert.equal(locateLabel(media, { id: 'r', type: 'radio' }, () => true), 'Show in Radio');
  assert.equal(locateLabel(media, { source: 'computer', type: 'video' }), 'Show in Movies');
  assert.equal(locateLabel(neither, { source: 'computer', type: 'video' }), 'Show in Computer');
});

function makeNav(doc) {
  const nav = doc.createElement('nav');
  nav.id = 'modes-nav';
  const buttons = {};
  for (const id of BUILTIN_TAB_IDS) {
    const node = buttons[id] = doc.createElement('button');
    node.className = 'mode-btn';
    node.dataset.mode = id;
    node.textContent = TOP_TABS[id];
    nav.append(node);
  }
  const shown = () => nav.children.filter(button => !button.hidden).map(button => button.dataset.mode);
  return { nav, buttons, shown };
}

test('topbar preserves built-in identity and browser audio through rearrangement, editing and reset', t => {
  const { doc } = createMediaDom(t);
  const { nav, buttons, shown } = makeNav(doc);
  doc.body.append(nav);
  buttons.browser.classList.add('has-browser-audio');
  const settings = { uiLayout: custom('movies', 'about', 'music', 'tuner') };
  assert.equal(syncLayoutTopbar(nav, settings, 'movies', { doc, editing: true }), 'movies');
  assert.deepEqual(shown(), settings.uiLayout.tabs);
  assert.equal(nav.children[0].getAttribute('aria-current'), 'page');
  assert.equal(nav.children[0].getAttribute('draggable'), 'true');
  assert.equal(buttons.browser.hidden, true);
  assert.ok(Object.values(buttons).every(node => node.parentElement === nav));
  assert.ok(nav.children.slice(4).every(node => node.hidden && !node.hasAttribute('draggable')));
  syncLayoutTopbar(nav, { uiLayout: custom('browser', 'music') }, 'browser', { doc });
  assert.equal(nav.children[0], buttons.browser);
  assert.ok(buttons.browser.classList.contains('has-browser-audio'));
  assert.equal(nav.querySelectorAll('.is-custom-tab').length, 1);
  assert.equal(syncLayoutTopbar(nav, { tabsShown: { tuner: false } }, 'tuner', { doc }), 'library');
  assert.deepEqual(nav.children, Object.values(buttons));
  assert.equal(buttons.tuner.hidden, true);
  assert.ok(nav.children.every(node => !node.children.length && !node.hasAttribute('draggable')));
});

test('classic player controls stay visible and centering previews before locking', t => {
  const root = createMediaDom(t).doc.documentElement;
  applyLayoutDocumentState(root, {});
  const { dataset } = root;
  assert.equal(dataset.chromePlayerEq, 'on');
  assert.equal(dataset.chromePlayerPicture, 'on');
  assert.equal(dataset.chromeRemoveAllFavorites, 'on');
  assert.equal(dataset.chromeCenterPlayerControls, 'off');
  const chrome = { showPlayerEq: false, showPlayerPicture: false, showRemoveAllFavorites: false, centerPlayerControls: true };
  for (const editing of [true, false]) {
    applyLayoutDocumentState(root, { uiLayout: { ...custom('music'), chrome } }, editing);
    assert.equal(dataset.chromeCenterPlayerControls, 'on');
    for (const key of ['chromePlayerEq', 'chromePlayerPicture', 'chromeRemoveAllFavorites']) {
      assert.equal(dataset[key], editing ? 'on' : 'off');
    }
  }
});

test('Center playback controls keeps metadata first and centers the transport only in the rendered single row', () => {
  const css = readFileSync('src/styles/base/layout-editor.css', 'utf8').replace(/\s+/g, ' ');
  const center = ':root[data-chrome-center-player-controls="on"] ';
  const selector = center + '#player-bar:not(.is-capture-only, [data-measuring], [data-fit="stack"])';
  const grid = css.split(selector)[1].split('&')[0];
  assert.match(grid, /grid-template-areas: "meta progress controls actions volume" !important;/);
  assert.match(grid, /grid-template-columns: minmax\(var\(--player-meta-min\), 1\.4fr\) var\(--center-progress, minmax\(max-content, 1fr\)\) max-content/);
  assert.match(grid, /calc\(50% - var\(--player-center-tail, 190px\) - 8px\)/);
  assert.ok(css.includes(center + ':is(#app[data-wide-waveform="true"], #app:has(#player-seek.is-live)) { --center-progress: max-content; }'));
  assert.doesNotMatch(css, /\.player-(?:meta|controls) \{[^}]*\border:/);
});

test('editing temporarily reveals all controls and suspends compact spacing', t => {
  const root = createMediaDom(t).doc.documentElement;
  const chrome = Object.fromEntries(Object.keys(DEFAULT_LAYOUT_CHROME).map(key => [key, key === 'compactTopbar']));
  const settings = { uiLayout: { ...custom('music'), chrome } };
  for (const editing of [true, false]) {
    applyLayoutDocumentState(root, settings, editing);
    assert.equal(root.dataset.layoutEditing, String(editing));
    assert.equal(root.dataset.layoutLocked, String(!editing));
    for (const key of Object.keys(chrome).filter(key => key.startsWith('show'))) {
      assert.equal(root.dataset['chrome' + key.slice(4)], editing ? 'on' : 'off');
    }
    assert.equal(root.dataset.chromeCompactTopbar, editing ? 'off' : 'on');
    assert.equal(root.classList.contains('is-compact-topbar'), !editing);
  }
});

const fire = (target, type = 'click', fields = {}) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
function delegated(nav, target, type, fields) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  Object.defineProperty(event, 'target', { value: target });
  nav.dispatchEvent(event);
  return event;
}

async function layoutDom(t) {
  const { doc, host, storage } = await profile(t);
  const app = doc.createElement('div');
  app.id = 'app';
  const header = doc.createElement('header');
  const { nav, buttons, shown } = makeNav(doc);
  header.append(nav);
  host.id = 'view-host';
  app.append(header, host);
  doc.body.append(app);
  doc.getElementById = id => [app, nav, host].find(el => el.id === id);
  return { app, doc, nav, buttons, shown, storage };
}

async function editorHarness(t) {
  const { app, doc, nav, buttons, shown, storage } = await layoutDom(t);
  function sync() {
    const { settings, mode } = getState();
    applyLayoutDocumentState(doc.documentElement, settings, editor.editing);
    const next = syncLayoutTopbar(nav, settings, mode, { editing: editor.editing, doc });
    if (next !== mode) setMode(next);
    editor.sync();
  }
  const editor = createLayoutEditor({ doc, getState, saveSettings, setMode, onEditingChange: sync });
  const off = [subscribe('settings-change', sync), subscribe('mode-change', sync)];
  t.after(() => { editor.setEditing(false); off.forEach(stop => stop()); });
  const click = label => {
    const button = app.querySelectorAll('button').find(node => node.textContent === label && !node.hidden);
    assert.ok(button, label);
    if (!button.disabled) fire(button);
    return button;
  };
  const saved = () => JSON.parse(storage.get(EXTRA_SETTINGS_STORAGE_KEY)).uiLayout;
  return { app, doc, editor, nav, buttons, shown, click, saved };
}

test('live editor previews presets, adds a tab, moves it, removes it safely and locks with focus restored', async t => {
  const { app, doc, editor, nav, shown, click, saved } = await editorHarness(t);
  editor.setEditing(true);
  const bar = app.children[1];
  assert.equal(bar.id, 'layout-editor-bar');
  assert.equal(bar.getAttribute('role'), 'region');
  assert.equal(app.children[2].id, 'view-host');
  const select = bar.querySelector('select');
  select.value = 'minimal';
  fire(select, 'change');
  assert.deepEqual(shown(), ['library', 'now-playing']);
  assert.equal(saved().chrome.showTopbarSleep, false);
  click('+ Add tab');
  assert.equal(app.querySelector('.layout-popover').querySelectorAll('button').length, 10);
  click('Movies');
  assert.equal(getState().mode, 'movies');
  assert.equal(select.value, 'custom');
  click('\u2190 Move left');
  assert.deepEqual(saved().tabs, ['library', 'movies', 'now-playing']);
  click('Move right \u2192');
  assert.deepEqual(saved().tabs, ['library', 'now-playing', 'movies']);
  click('Remove tab');
  assert.equal(getState().mode, 'now-playing');
  click('Remove tab');
  assert.equal(click('Remove tab').disabled, true);
  assert.deepEqual(saved().tabs, ['library']);
  click('Reset');
  assert.deepEqual(saved(), DEFAULT_UI_LAYOUT);
  assert.deepEqual(shown(), BUILTIN_TAB_IDS);
  click('Lock layout');
  assert.ok(!app.contains(bar));
  assert.equal(doc.activeElement, nav.children[0]);
  assert.equal(doc.documentElement.dataset.layoutLocked, 'true');
  assert.ok(nav.children.every(btn => !btn.hasAttribute('draggable') && !btn.classList.contains('is-layout-editing')));
});

test('chrome popover persists each control and Escape dismisses the panel before locking', async t => {
  const { app, doc, editor, click, saved } = await editorHarness(t);
  editor.setEditing(true);
  click('Toolbar & chrome');
  const panel = app.querySelector('.layout-popover');
  const checks = panel.querySelectorAll('input');
  assert.equal(checks.find(el => el.dataset.chrome === 'showComputerViewSwitchers').parentNode.textContent,
    'File view & folder layout switchers');
  assert.deepEqual(checks.map(check => check.dataset.chrome), Object.keys(DEFAULT_LAYOUT_CHROME));
  for (const label of ['Show EQ button', 'Show Picture button', 'Center playback controls', 'Show "Remove all favorites"']) {
    assert.ok(checks.some(check => check.parentNode.textContent === label));
  }
  for (const check of checks) {
    check.checked = !check.checked;
    fire(check, 'change');
    assert.equal(saved().chrome[check.dataset.chrome], check.checked);
  }
  assert.equal(doc.documentElement.dataset.chromeTopbarSleep, 'on');
  assert.equal(editor.handleEscape(), true);
  assert.equal(doc.activeElement.textContent, 'Toolbar & chrome');
  assert.equal(editor.editing, true);
  assert.equal(app.contains(panel), false);
  assert.equal(editor.handleEscape(), true);
  assert.equal(editor.editing, false);
  assert.equal(app.children.length, 2);
  assert.equal(doc.documentElement.dataset.chromeTopbarSleep, 'off');
  assert.equal(doc.documentElement.dataset.chromeCompactTopbar, 'on');
  assert.equal(editor.handleEscape(), false);
});

test('context menu restores the invoking tab, falls back if hidden, and locking twice leaves focus alone', async t => {
  const { app, doc, buttons, editor } = await editorHarness(t);
  buttons.tuner.focus();
  editor.openContextMenu({ target: buttons.tuner });
  assert.equal(buttons.tuner.hasAttribute('aria-expanded'), false);
  const menu = app.querySelector('.layout-context-menu');
  assert.equal(fire(menu, 'keydown', { key: 'Escape' }), false);
  assert.equal(editor.panelOpen, false);
  assert.equal(doc.activeElement, buttons.tuner);
  editor.setEditing(false);
  assert.equal(doc.activeElement, buttons.tuner);
  editor.openContextMenu({ target: buttons.tuner });
  buttons.tuner.hidden = true;
  assert.equal(editor.handleEscape(), true);
  assert.equal(doc.activeElement, buttons.library);
});

test('a context preset restores focus only after checking which tabs the preset kept', async t => {
  const { doc, buttons, editor, click, nav } = await editorHarness(t);
  editor.openContextMenu({ target: buttons.tuner });
  click('Radio & TV');
  assert.equal(doc.activeElement, buttons.tuner);
  editor.openContextMenu({ target: buttons.tuner });
  click('Media Center');
  assert.equal(buttons.tuner.hidden, true);
  assert.equal(doc.activeElement, nav.children.find(button => button.dataset.mode === getState().mode));
  assert.equal(doc.activeElement.hidden, false);
});

test('a layout checkbox consumes Escape inside its popover before the document can lock editing', async t => {
  const { app, doc, editor, click } = await editorHarness(t);
  editor.setEditing(true);
  const trigger = click('Toolbar & chrome');
  const panel = app.querySelector('.layout-popover');
  const event = delegated(panel, panel.querySelector('input'), 'keydown', { key: 'Escape' });
  assert.equal(event.defaultPrevented, true);
  assert.equal(editor.panelOpen, false);
  assert.equal(editor.editing, true);
  assert.equal(doc.activeElement, trigger);
});

test('context menu, keyboard and drag use the same tab order and cannot change it after locking', async t => {
  const { nav, buttons, editor, shown, click, saved } = await editorHarness(t);
  editor.openContextMenu({ clientX: 8, clientY: 12 });
  click('Radio & TV');
  assert.equal(editor.editing, false);
  assert.deepEqual(shown(), presets['radio-tv'][0]);
  editor.openContextMenu({});
  click('Edit Layout');
  const key = (target, key, altKey = false) => delegated(nav, target, 'keydown', { key, altKey });
  assert.ok(key(buttons.tuner, 'ArrowLeft', true).defaultPrevented);
  assert.deepEqual(saved().tabs.slice(0, 3), ['radio', 'tuner', 'tv']);
  key(buttons.tuner, 'ArrowRight', true);
  assert.equal(saved().tabs[2], 'tuner');
  const dataTransfer = { setData() {} };
  delegated(nav, buttons.tuner, 'dragstart', { dataTransfer });
  delegated(nav, nav.children[0], 'dragover', { dataTransfer });
  assert.ok(nav.children[0].classList.contains('is-layout-drop'));
  delegated(nav, nav.children[0], 'dragleave', { relatedTarget: buttons.tuner });
  assert.ok(nav.children[0].classList.contains('is-layout-drop'));
  delegated(nav, nav.children[0], 'dragleave', { relatedTarget: null });
  assert.ok(!nav.children[0].classList.contains('is-layout-drop'));
  delegated(nav, nav.children[0], 'dragover', { dataTransfer });
  delegated(nav, nav.children[0], 'drop', { dataTransfer });
  assert.deepEqual(saved().tabs.slice(0, 3), ['tuner', 'radio', 'tv']);
  assert.equal(getState().mode, 'radio');
  key(nav.children[1], 'Delete');
  assert.equal(getState().mode, 'tv');
  editor.openContextMenu({});
  click('Lock Layout');
  assert.equal(key(buttons.tuner, 'Delete').defaultPrevented, false);
  assert.equal(saved().tabs[0], 'tuner');
});

test('Appearance live preset selection and Edit Layout close the modal before entering the editor', async t => {
  const { doc } = await profile(t);
  const html = renderAppearanceTabHtml().appearance;
  assert.match(html, /<label for="settings-layout-preset">Layout preset/);
  assert.match(html, /<button class="btn"[^>]*data-act="edit-layout"[^>]*>Edit Layout\u2026/);
  const root = doc.createElement('div');
  doc.body.append(root);
  const controls = new Map();
  root.querySelector = key => {
    if (!controls.has(key)) controls.set(key, doc.createElement(key.startsWith('select') ? 'select' : 'input'));
    return controls.get(key);
  };
  const toggles = BUILTIN_TAB_IDS.map(id => {
    const el = doc.createElement('input');
    el.dataset.showTab = id;
    return el;
  });
  root.querySelectorAll = () => toggles;
  const preset = root.querySelector('#settings-layout-preset');
  preset.querySelector = () => doc.createElement('option');
  const events = [];
  const stop = subscribe('edit-layout', () => events.push('edit'));
  const bindings = bindAppearanceTab(root, getState(), () => events.push('close'));
  t.after(() => { stop(); bindings.unsubscribeTabControls(); bindings.unsubscribeTunerVisualizer?.(); });
  saveSettings({ defaultMode: 'about' });
  const about = toggles.find(el => el.dataset.showTab === 'about');
  about.checked = false;
  fire(about, 'change');
  assert.equal(root.querySelector('select[data-field="defaultMode"]').value, 'library');
  preset.value = 'media-center';
  fire(preset, 'change');
  assert.equal(getState().settings.uiLayout.preset, 'media-center');
  const launch = root.querySelector('select[data-field="defaultMode"]');
  assert.deepEqual(launch.children.map(el => el.value), presets['media-center'][0]);
  assert.equal(toggles[0].disabled, false);
  assert.equal(toggles[0].checked, false);
  launch.value = 'audiobooks';
  fire(launch, 'change');
  assert.equal(getState().settings.defaultMode, 'audiobooks');
  fire(root.querySelector('[data-act="edit-layout"]'));
  assert.deepEqual(events, ['close', 'edit']);
});

test('editor code loads on demand and the locked chrome rules precede responsive overrides', () => {
  const main = readFileSync('src/main.js', 'utf8');
  assert.match(main, /await import\('\.\/lib\/layout-editor\.js'\)/);
  assert.doesNotMatch(main, /^import .*from .*layout-editor/m);
  assert.match(main, /event\.ctrlKey && event\.shiftKey.*=== 'l'/);
  assert.match(main, /event\.key === 'Escape'/);
  assert.match(main, /document\.addEventListener\('keydown', onLayoutKeydown\);/);
  assert.doesNotMatch(main, /stopImmediatePropagation/);
  const base = readFileSync('src/styles/base.css', 'utf8');
  assert.match(base, /layout-editor\.css';\s*@import '\.\/base\/responsive-and-a11y\.css'/);
  const css = readFileSync('src/styles/base/layout-editor.css', 'utf8');
  for (const match of css.matchAll(/z-index: (\d+)/g)) assert.ok(Number(match[1]) < 50);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
  assert.match(css, /@media \(min-width: 1081px\) and \(max-width: 1240px\)\s*\{\s*:root\.is-compact-topbar \.mode-btn\s*\{\s*padding-inline: 4px;/);
});

test('locked media presets hide layout controls but leave the primary view picker reachable', () => {
  const css = readFileSync('src/styles/base/layout-editor.css', 'utf8');
  for (const id of ['media-center', 'local-hifi']) {
    assert.equal(applyLayoutPreset(id).chrome.showComputerViewSwitchers, false);
  }
  assert.doesNotMatch(css, /\.computer-view-picker/);
  assert.match(css, /data-chrome-computer-view-switchers="off"\]\s*:is\(\.computer-file-view-switch, \.computer-folder-layout-switch\)/);
  assert.match(css, /data-layout-locked="true"\]\[data-chrome-computer-personal-strip="off"\][^{]*\.computer-personal-strip[^{}]*\.computer-selection-add-playlist[^{}]*\{\s*display: none;/);
});

test('the real layout shortcut ignores typing and overlays, toggles editing and gives popovers first Escape', async t => {
  const { app, doc, buttons } = await layoutDom(t);
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: doc.defaultView, document: doc });
  t.after(() => Object.assign(globalThis, previous));
  const { onLayoutKeydown } = await import('../src/main.js');
  const shortcut = async (target = buttons.library, escape = false) => {
    const event = new Event('keydown', { cancelable: true });
    Object.assign(event, { key: escape ? 'Escape' : 'L', ctrlKey: !escape, shiftKey: !escape });
    Object.defineProperty(event, 'target', { value: target });
    await onLayoutKeydown(event);
    return event.defaultPrevented;
  };
  const escape = () => shortcut(doc.activeElement, true);
  assert.equal(await shortcut(doc.createElement('input')), false);
  assert.equal(await shortcut(doc.createElement('textarea')), false);
  assert.equal(await shortcut({ isContentEditable: true }), false);
  assert.equal(await shortcut(), true);
  assert.equal(app.children[1].id, 'layout-editor-bar');
  doc.fullscreenElement = app;
  assert.equal(await escape(), false);
  assert.equal(await shortcut(), false);
  doc.fullscreenElement = null;
  const inline = doc.createElement('section');
  inline.className = 'computer-showcase-editor';
  const cancel = doc.createElement('button');
  inline.append(cancel);
  for (const target of [cancel, doc.createElement('input'), doc.createElement('textarea'), { isContentEditable: true },
    { closest: selector => selector.includes('[role="dialog"]') }]) {
    assert.equal(await shortcut(target, true), false);
    assert.equal(await shortcut(target), false);
  }
  const prevented = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  prevented.preventDefault();
  onLayoutKeydown(prevented);
  assert.equal(doc.documentElement.dataset.layoutEditing, 'true');
  const modal = doc.createElement('div');
  modal.className = 'modal-backdrop';
  doc.body.append(modal);
  assert.equal(await escape(), false);
  modal.remove();
  fire(app.querySelectorAll('button').find(node => node.textContent === '+ Add tab'));
  assert.ok(app.querySelector('.layout-popover'));
  assert.ok(await escape());
  assert.equal(app.querySelector('.layout-popover'), null);
  assert.equal(doc.documentElement.dataset.layoutLocked, 'false');
  assert.ok(await escape());
  assert.equal(doc.activeElement, buttons.library);
  assert.equal(doc.documentElement.dataset.layoutLocked, 'true');
  assert.ok(await shortcut());
  assert.ok(await shortcut());
  assert.equal(app.children.length, 2);
});
