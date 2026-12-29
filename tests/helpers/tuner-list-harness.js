// Runs the Tuner's real list-change functions (setBand, changeListByHand,
// publishStations, finishLoad, step...) from src/modes/tuner.js in a small
// sandbox, with the player, DOM and network stubbed out. Every tune the dial
// would start goes through dialSettle.schedule, so `calls.tunes` counts them.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

import { dialTurn, wheelSteps } from '../../src/modes/tuner-dial.js';
import { normalizeSelectedBands, sameSelectedBands, toggleSelectedBands } from '../../src/modes/tuner-media.js';
import { mountTunerStationList } from '../../src/modes/tuner-station-list.js';
import { FakeElement } from './fake-dom.js';

export const tunerSource = readFileSync(new URL('../../src/modes/tuner.js', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');

/** The text of one top-level function in tuner.js. */
export function tunerFunction(name) {
  const match = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(tunerSource);
  if (!match) throw new Error(`tuner.js has no top-level function ${name}`);
  const rest = tunerSource.slice(match.index);
  return rest.slice(0, rest.indexOf('\n}\n') + 2);
}

const REAL = [
  'chooseManually', 'syncBandButtons', 'reconcileBands', 'changeListByHand', 'scheduleTune', 'setBand', 'applySelectedBands',
  'publishStations', 'finishLoad', 'step', 'advanceEndedQueue', 'advanceNext', 'tuneCurrent',
  'bindDialEvents', 'applyRotation', 'settleDial', 'el', 'buildShell',
];

const station = (band, n, source = 'src') => ({ id: `${band}:${n}`, source, type: band, name: `${band} ${n}` });

function testElement(tag) {
  const node = new FakeElement('', tag);
  node.closest = (selector) => selector === '[role="option"]' && node.getAttribute('role') === 'option' ? node : null;
  node.replaceChildren = (...children) => { node.children = children; };
  node.contains = (child) => node.children.includes(child);
  node.focus = () => {};
  node.scrollTop = 0;
  node.querySelector = (selector) => selector === '.dial-body' ? new FakeElement() : null;
  return node;
}

/** A sandboxed Tuner. `lists` maps a band to the stations its loads publish. */
export function createTunerListHarness({
  band = 'radio', currentItem = null, browserLeading = false, followed = null, stations = [],
  lists = { radio: [station('radio', 1), station('radio', 2)], tv: [station('tv', 1), station('tv', 2)] },
} = {}) {
  const calls = { tunes: 0, loads: 0, plays: 0 };
  const app = { currentItem, browserLeading, queue: null, mode: 'tuner', settings: {} };
  const state = {
    band, selectedBands: [band], stations: [...stations], index: 0, sourceFilter: 'all', country: '',
    loadGen: 0, sourceStates: new Map(), loading: false, rotationDeg: 0, cardSize: 'small',
  };
  const context = {
    state, followed, turning: false, queuedStopId: '', pendingStart: null, ignoredId: '', ignoredQueue: null, lists,
    dialSettle: {
      cancel() { delete calls.scheduled; },
      schedule(options) { calls.tunes++; calls.scheduled = options; },
    },
    ui: {
      bandSwitch: { children: [] }, cancelDial() {}, layout: { sync() {} }, dialBody: { setAttribute() {} },
      stationList: { select() {}, clearPointerSelection() {} },
    },
    window: new EventTarget(),
    document: { createElement: testElement },
    subs: [],
    FAVORITES_BAND: 'favorites',
    WEB_BAND: 'web',
    ownBands: [{ id: 'music', label: 'Music' }],
    COUNTRIES: [{ code: '', label: 'All countries' }, { code: 'DE', label: 'Germany' }],
    TUNER_BACKGROUND_RELEASED: false,
    TUNER_CARD_SIZES: ['small'],
    TUNER_CARD_SIZE_LABELS: { small: 'Small' },
    cardPictures: () => false,
    bindTunerPlaylistNames() {},
    buildDialSvg: () => '',
    mountTunerStationList,
    makeStationOption: () => testElement('div'),
    getState: () => ({ ...app, isPlaying: Boolean(app.currentItem) }),
    saveSettings: (patch) => Object.assign(app.settings, patch),
    computerQueueState: () => app.queue,
    isBrowserLeadingBar: () => app.browserLeading,
    cardArt: { clear() {} },
    shuffleBag: { reset() {}, mark() {} },
    isWebBookmarkItem: () => false,
    isWebBand: (band) => band === 'web',
    isMixedBands: () => state.selectedBands.length > 1,
    isFavoritesBand: (band) => band === 'favorites',
    isOwnBand: (band) => band === 'music',
    isAlbumOnlyScope: () => false,
    stationPosition: (item) => state.stations.findIndex((station) => station.id === item?.id),
    tunerShuffleActive: () => false,
    alreadyPlaying: (station) => station.id === app.currentItem?.id,
    withoutFavoriteName: (item) => item,
    toggleSelectedBands,
    sameSelectedBands,
    visibleBandIds: () => ['favorites', 'radio', 'tv', 'music', 'web'],
    isFavoritesSource: (value) => String(value || '').startsWith('favorites'),
    normalizeSelectedBands, syncShuffleToggle() {}, BAND_MIX_HINT: 'Mix',
    // A load clears the dial, then the band's source answers and the load ends.
    loadStations() {
      calls.loads++;
      state.stations = [];
      state.index = 0;
      context.publishStations('src', context.lists[state.band] || []);
      context.finishLoad();
    },
    setStations(list) { state.stations = list; },
    mergeSourceItems: (current, sourceId, items) => [...current.filter((s) => s.source !== sourceId), ...items],
    followPlayback() {},
    showSelection(index = state.index) {
      state.index = index;
      state.rotationDeg = context.restingRotation(index);
    },
    renderStationCaption() {},
    renderStationList() {},
    autoRetry: { settle: () => false },
    sourceRetries: { stop() {} },
    dialCanTurn: (count) => count > 1,
    dialTurn, wheelSteps,
    restingRotation: (index) => Math.max(0, index) * 12,
    updateFrequencyDisplay() {},
    playItem(item) { calls.plays++; calls.lastPlayed = item.id; },
  };
  runInNewContext(REAL.map(tunerFunction).join('\n'), context);
  return { context, state, calls, app };
}
