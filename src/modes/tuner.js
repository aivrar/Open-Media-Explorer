/**
 * Tuner Mode - skeuomorphic dial for live radio + live TV.
 *
 * v1 simplification: dial rotation maps linearly to a 1D index into the current
 * station array. Mouse-drag or the mouse wheel over the dial rotates it. Arrow keys also work. Each station
 * shows its honest position in the current list ("12 of 80"), not a made-up
 * frequency that would change whenever the list reloads.
 *
 * Source "My favorites" puts only the user's starred stations for the band
 * on the dial (no network needed). That choice is remembered in settings.
 * Each favorites category with stations in it follows as its own entry
 * ("\u2605 Rock"), for this session; see lib/favorite-groups.js.
 */

import { browseLiveOne, browsePageOne } from '../lib/search.js';
import { view as libraryView, addItems as addLibraryItems, PAGE_SIZE as LIBRARY_PAGE_SIZE } from './library/state.js';
import {
  BROWSER_BAR_CHANGE, getComputerPlayMessage, getNowPlaying, isBrowserLeadingBar, playItem,
  registerBrokenNextProvider, releaseTunerVideoSpace, showComputerPlayMessage, stop as stopNativePlayer,
  syncBrokenNextVisibility, tunerPlaybackStatus,
} from '../lib/player.js';
import {
  browserAction,
  fetchBrowserBookmarks,
  getBrowserState,
  isWebBookmarkItem,
  makeBrowserFavoriteItem,
  makeLiveBrowserItem,
  openInBrowser,
  subscribeBrowserState,
  webItemUrl,
  webUrlComparisonKey,
} from '../lib/browser-client.js';
import { subscribe, getState, saveSettings, isFavorite } from '../lib/state.js';
import { isComputerFavoriteId } from '../lib/profile-storage.js';
import { isTabShown } from '../lib/top-tabs.js';
import { hasLocalMediaTab } from '../lib/layout-config.js';
import { getComputerLibrary, subscribeComputerLibrary } from '../lib/computer-library.js';
import { COMPUTER_LOCK_EVENT, isComputerMediaLocked } from '../lib/computer-lock.js';
import { computerQueueState, moveComputerQueue, playComputerEntries, setComputerShuffle } from '../lib/computer-play.js';
import { createShuffleBag } from '../lib/auto-advance.js';
import { computerItemId } from '../lib/computer-catalog.js';
import { computerGroupStar } from './computer-star.js';
import {
  activeTunerStop, computerSelection, computerStops, FAVORITES_BAND, favoriteComputerStops, interleaveBandLists, isFavoritesBand,
  isLiveBand, isOwnBand, isWebBand, mixedComputerFavoriteStop, mixedStopsCaption, normalizeSelectedBands, ownBands, ownStopBand,
  ownStopTag, playingBand, sameSelectedBands, toggleSelectedBands, tunerFollow, visibleBands, WEB_BAND,
} from './tuner-media.js';
import { receiverLine } from './tuner-receiver.js';
import { catalogScheduler, CATALOG_PRIORITY } from '../lib/catalog-scheduler.js';
import { loadPlaylistBadgeNames, playlistBadgeName } from '../lib/playlists.js';
import { SOURCES, getSourceLabel } from '../lib/sources.js';
import { contentBadgeText, filterContentItems, isContentAllowed } from '../lib/content-rating.js';
import { NOW_PLAYING_EVENT } from '../lib/now-playing.js';
import { TUNER_CARD_SIZES, TUNER_CARD_SIZE_LABELS, normalizeTunerCardSize, tunerCardsShowPictures } from '../lib/tuner-card-size.js';
import { artworkInitials } from '../lib/initials.js';
import { expectsPicture, hasPicture } from '../lib/video-picture.js';
import { createTunerCardArt } from '../lib/tuner-card-art.js';
import { onStationImagesChange } from '../lib/station-images.js';
import {
  mergeSourceItems, failedSourceState, liveStatusText, refreshKeepsList, createLiveRetry, createSourceRetries,
  runLiveLoad,
} from '../lib/live-load.js';
import { favoritesInDisplayOrder, normalizeFavoritesSort } from '../lib/favorites-order.js';
import { favoriteNamesSnapshot, withFavoriteName, withoutFavoriteName } from '../lib/favorite-names.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupCounts, favoriteGroupsSnapshot, UNCATEGORIZED } from '../lib/favorite-groups.js';
import { attachTunerBackground } from './tuner-background.js';
import { buildDialSvg, createDialSettle, dialTurn, fitDialReadout, setDialStationName, wheelSteps } from './tuner-dial.js';
import { mountToneKnobs } from './tuner-tone-knobs.js';
import { placeTunerPart, tunerStageLayout } from './tuner-layout.js';
import { mountTunerStationList } from './tuner-station-list.js';
import {
  TUNER_BACKGROUND_RELEASED, tunerBackgroundLevelPatch, tunerBackgroundShownLevel,
} from '../lib/tuner-background.js';
import { bindVolumeStepper } from '../lib/volume-stepper.js';
import { onDidNotPlayChange } from '../lib/did-not-play.js';
import { didNotPlayNote } from '../lib/did-not-play-view.js';
import {
  compactStreamLabel, onPlayedStreamChange, stationStreamFacts, streamTooltipLine,
} from '../lib/played-streams.js';
import { formatStreamQuality } from '../lib/stream-quality.js';
import { lastOutsideAnswerAt, onOutsideAnswer } from '../lib/connection-evidence.js';
import { setTunerBandReader } from '../lib/tuner-band.js';

export { dialTurn, wheelSteps } from './tuner-dial.js';

const COUNTRIES = [
  { code: '', label: 'All countries' },
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'JP', label: 'Japan' },
  { code: 'BR', label: 'Brazil' },
  { code: 'AU', label: 'Australia' },
  { code: 'CA', label: 'Canada' },
  { code: 'IN', label: 'India' },
  { code: 'MX', label: 'Mexico' },
  { code: 'ZA', label: 'South Africa' },
];

const state = {
  band: 'radio',
  // The bands on the dial. One band is the Tuner as it always was; several
  // (Radio, TV, Music, Videos, Audiobooks, Web) mix their stops on one dial.
  // Favorites always stands alone. `band` is always one of them.
  selectedBands: ['radio'],
  country: '',
  stations: [],
  index: 0,
  loading: false,
  loadGen: 0,
  rotationDeg: 0,
  requestAbort: null,
  sourceFilter: 'all', // 'all' | 'favorites' | 'favgroup:<category id>' | source id
  sourceStates: new Map(),
  enabledSignature: '',
  contentPreference: false,
  favoritesSort: '',
  cardSize: 'small', // Settings > Appearance > Tuner card size
  videoTitles: 'metadata', // Computer Videos > Titles: Metadata | File name
  listKey: '', // band, country, source and settings the live list on the dial was loaded for
  musicView: 'albums', // 'albums' | 'songs' on Music band
  nextScope: 'all', // 'all' (whole source list) | 'album' (current album only on Music > Albums)
};

const ui = {};
let followed = null;
const dialSettle = createDialSettle(tuneCurrent, { onSchedule: markTuningStop });
const shuffleBag = createShuffleBag();
let queuedStopId = '';
let pendingStart = null;
let ignoredId = '';
let ignoredQueue = null;
let turning = false;
let ownView = null;
let extraStation = null;
const favoriteViews = new Map();
let offlineFolders = new Set();

/** True while more than one band is chosen: the dial then holds a mix. */
export function isMixedBands() {
  return state.selectedBands.length > 1;
}

/** The bands chosen on the bar, in bar order. */
export function tunerSelectedBands() {
  return [...state.selectedBands];
}

function selectedLiveBands() {
  return state.selectedBands.filter(isLiveBand);
}

/** A band chosen alone: the Tuner as it was before bands could be mixed. */
function setSingleBand(band) {
  state.band = band;
  state.selectedBands = [band];
}

/** Take a new choice of bands. `band` is the first of them: in a mix that is
 *  never Web (last on the bar) or Favorites (alone), so the single-band
 *  checks on `band` never mistake a mix for those. */
function applySelectedBands(next) {
  state.selectedBands = next;
  state.band = next[0];
}

// What each live band's sources last answered while bands are mixed, by
// "<band>:<source id>". The dial's mixed list is built from these, the
// Computer lists and the Web stops (see collectMixedStops).
const mixedLive = new Map();

const PAGED_LIVE_SOURCES = new Set(['radio-browser', 'iptv-org']);
let growthAbort = null;
const growthTimers = new Map();
const growthActiveSources = new Set();
const pagedCursors = new Map();

function stopLiveGrowth() {
  for (const timer of growthTimers.values()) clearTimeout(timer);
  growthTimers.clear();
  growthActiveSources.clear();
  pagedCursors.clear();
  growthAbort?.abort();
  growthAbort = null;
}

export function formatDialChannel(index) {
  return index >= 0 ? `CH ${index + 1}` : '\u2014';
}

export function formatDialChannelCount(count) {
  const n = Math.max(0, Number(count) || 0);
  if (n <= 0) return '';
  return `${n.toLocaleString()} channel${n === 1 ? '' : 's'}`;
}

export function cachedLiveSourceItems(sourceId, { band, country = '', settings = getState().settings } = {}, pool = libraryView.items) {
  const code = String(country || '').trim().toUpperCase();
  const seen = new Set();
  const raw = (pool || []).filter((item) => {
    if (!item?.id || item.source !== sourceId) return false;
    if (item.delivery !== 'live' || item.type !== band) return false;
    if (code && String(item.country || '').toUpperCase() !== code) return false;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return filterContentItems(raw, settings);
}

function syncPagedItemsToLibrary(sourceId, page) {
  if (!page) return;
  if (Array.isArray(page.items) && page.items.length) {
    addLibraryItems(page.items, '', { kind: 'finite' });
  }
  const progress = libraryView.sourceProgress?.get(sourceId);
  if (progress) {
    progress.cursor = page.cursor ?? progress.cursor;
    progress.loaded = (progress.loaded || 0) + (page.items?.length || 0);
    if (page.exhausted === true) {
      progress.exhausted = true;
      libraryView.exhausted?.add(sourceId);
    }
  }
}

function stopSaved(stop) {
  return stop.entries ? (stop.starEntries || stop.entries).every(entry => isFavorite(computerItemId(entry))) : isFavorite(stop.id);
}

function videoTitleSource(settings) {
  return settings?.computerVideoTitles === 'filename' ? 'filename' : 'metadata';
}

function ownStopView(band, favorites, groupId = '') {
  const musicView = band === 'music' ? state.musicView : 'albums';
  const titleSource = band === 'videos' ? videoTitleSource(getState().settings) : undefined;
  const all = computerStops(getComputerLibrary().items, band, { musicView, titleSource });
  if (!favorites && !groupId) return all;
  if (groupId) {
    const groups = favoriteGroupsSnapshot();
    const inChosen = (id) => isFavorite(id) && groups.inGroup(id, groupId);
    return favoriteComputerStops(all, band, inChosen);
  }
  const cacheKey = band === 'music' ? `${band}:${musicView}` : band === 'videos' ? `${band}:${titleSource}` : band;
  if (favoriteViews.get(cacheKey)?.all !== all) {
    favoriteViews.set(cacheKey, { all, view: favoriteComputerStops(all, band, isFavorite) });
  }
  return favoriteViews.get(cacheKey).view;
}

function ownFavoriteGroups(band) {
  const all = ownStopView(band, true);
  if (!all.stations.length) return [];
  const ids = new Set();
  for (const station of all.stations) {
    for (const entry of station.starEntries || station.entries || []) ids.add(computerItemId(entry));
  }
  const favItems = [...ids].map((id) => ({ id }));
  const { counts } = favoriteGroupCounts(favItems);
  return favoriteGroupsSnapshot().groups.filter((group) => (counts.get(group.id) || 0) > 0);
}

function availableEntry(entry) {
  return !entry.error && !offlineFolders.has(entry.folder) && !getComputerLibrary().missingFiles.has(entry.id);
}

function chooseManually({ cancelDrag = true } = {}) {
  ignoredId = getState().currentItem?.id || '';
  ignoredQueue = computerQueueState()?.originalEntries ?? null;
  followed = null;
  turning = false;
  queuedStopId = '';
  pendingStart = null;
  dialSettle.cancel();
  if (cancelDrag) ui.cancelDial?.();
}

/** Audiobooks alone on the dial always play in order. */
export function isAudiobooksOnly(bands) {
  return Array.isArray(bands) && bands.length === 1 && bands[0] === 'audiobooks';
}

/** The Tuner Shuffle setting as it applies to the chosen bands. */
export function tunerShuffleActive(settings, bands = state.selectedBands) {
  return settings?.tunerShuffle === true && !isAudiobooksOnly(bands);
}

/** A band, country, source or list change only shows the new list: it never
 *  starts playback. Whatever is playing (a station, a local song, Browser
 *  audio) keeps playing until the user turns the dial or picks a station. */
function changeListByHand() {
  chooseManually();
  loadStations();
}

function scheduleTune(options) {
  const stopId = state.stations[state.index]?.id;
  if (!stopId) return;
  turning = true;
  dialSettle.schedule({ ...options, stopId });
}

function markTuningStop({ scroll = true } = {}) {
  const stop = state.stations[state.index];
  queuedStopId = stop && (!stop.entries || stop.entries.some(availableEntry)) ? stop.id : '';
  // During a wheel or key burst, move the mark without rebuilding the list.
  if (scroll) renderStationList();
  else ui.stationList?.select(activeStationIndex());
}

// A dial left empty because a source failed tries again by itself (twice),
// only while the Tuner is on screen; any reload the user asks for cancels it.
const autoRetry = createLiveRetry({
  run: () => { loadStations({ automatic: true }); },
  // A try due while the window is hidden waits until it is shown again.
  isShown: () => getState().mode === 'tuner' && Boolean(ui.root?.isConnected),
});

// A source that failed while others answered is asked again by itself
// (after 15 s, 60 s, then every 5 minutes, and at once when the line seems
// back) while the Tuner stays open; any new load and leaving the Tuner
// cancel it (see lib/live-load.js).
const sourceRetries = createSourceRetries({
  isShown: () => getState().mode === 'tuner' && Boolean(ui.root?.isConnected),
  onAnswer: onOutsideAnswer,
  lastAnswerAt: lastOutsideAnswerAt,
});

/** Only load artwork for options in the visible part of the list. */
function artInView(box) {
  if (!ui.list?.isConnected || !box?.isConnected) return false;
  const view = ui.list.getBoundingClientRect();
  const rect = box.getBoundingClientRect();
  return rect.height > 0 && rect.bottom > view.top && rect.top < view.bottom;
}

// Pictures on medium and large cards; see lib/tuner-card-art.js for how they
// wait for the dial to rest and load only for cards in view.
const cardArt = createTunerCardArt({
  isInView: artInView,
  allowed: (item) => item?.__contentHidden !== true && isContentAllowed(item, getState().settings)
    && (item.type !== 'video' || !item.entries || availableEntry(item.entries[0])),
});

function cardPictures() {
  return state.selectedBands.some(isOwnBand) || tunerCardsShowPictures(state.cardSize);
}

function el(tag, opts = {}, ...children) {
  const e = document.createElement(tag);
  if (opts.className) e.className = opts.className;
  if (opts.attrs) for (const [k, v] of Object.entries(opts.attrs)) e.setAttribute(k, v);
  if (opts.style) Object.assign(e.style, opts.style);
  if (opts.text != null) e.textContent = opts.text;
  if (opts.html != null) e.innerHTML = opts.html;
  if (opts.on) for (const [k, v] of Object.entries(opts.on)) e.addEventListener(k, v);
  for (const c of children) {
    if (c == null || c === false) continue;
    if (typeof c === 'string') e.appendChild(document.createTextNode(c));
    else e.appendChild(c);
  }
  return e;
}

function buildShell() {
  const root = el('div', {
    className: 'tuner-root',
    attrs: {
      tabindex: '0',
      'aria-label': 'Tuner dial. Use arrow keys to change station and Enter or Space to play.',
      'data-card-size': state.cardSize,
    },
  });
  ui.root = root;
  // Controls
  const controls = el('div', { className: 'tuner-controls' });
  const band = el('div', { className: 'tuner-band-switch tuner-bands', attrs: { role: 'group', 'aria-label': 'Bands' } });
  ui.bandSwitch = band;
  for (const b of [{ id: FAVORITES_BAND, label: '\u2605 Favorites' }, { id: 'radio', label: 'Radio' }, { id: 'tv', label: 'TV' }, ...ownBands, { id: WEB_BAND, label: 'Web' }]) {
    const on = state.selectedBands.includes(b.id);
    const btn = el('button', {
      className: on ? 'is-active' : '',
      attrs: { 'data-band': b.id, 'aria-pressed': on ? 'true' : 'false' },
      on: { click: () => setBand(b.id) },
      text: b.label,
    });
    band.appendChild(btn);
  }
  controls.appendChild(band);
  const filter = el('div', { className: 'tuner-filter' });
  ui.countrySel = el('select', { attrs: { 'aria-label': 'Country' } });
  for (const c of COUNTRIES) {
    const opt = el('option', { attrs: { value: c.code }, text: c.label });
    ui.countrySel.appendChild(opt);
  }
  ui.countrySel.value = state.country;
  ui.countrySel.addEventListener('change', () => { state.country = ui.countrySel.value; changeListByHand(); });
  filter.appendChild(ui.countrySel);
  ui.sourceSel = el('select', {
    className: 'tuner-source-select',
    attrs: { 'aria-label': 'Media source' },
    on: { change: () => {
      state.sourceFilter = ui.sourceSel.value;
      if (!isWebBand(state.band) && !isFavoritesBand(state.band) && !isMixedBands()) {
        const favoritesOnly = isFavoritesSource(state.sourceFilter);
        if ((getState().settings.tunerFavoritesOnly === true) !== favoritesOnly) {
          saveSettings({ tunerFavoritesOnly: favoritesOnly });
        }
      }
      shuffleBag.reset();
      changeListByHand();
    } },
  });
  filter.appendChild(ui.sourceSel);
  ui.musicViewLabel = el('label', { text: 'Show:' });
  ui.musicViewSel = el('select', {
    className: 'tuner-music-select',
    attrs: { 'aria-label': 'Music stops view' },
    on: { change: () => {
      chooseManually();
      state.musicView = ui.musicViewSel.value === 'songs' ? 'songs' : 'albums';
      shuffleBag.reset();
      cardArt.clear();
      if (isMixedBands()) refreshMixedStops();
      else loadFavoriteStations();
    } },
  },
  el('option', { attrs: { value: 'albums' }, text: 'Albums' }),
  el('option', { attrs: { value: 'songs' }, text: 'All songs' }));
  ui.musicViewSel.value = state.musicView;
  ui.musicViewLabel.hidden = ui.musicViewSel.hidden = true;
  filter.appendChild(ui.musicViewLabel);
  filter.appendChild(ui.musicViewSel);
  ui.nextScopeLabel = el('label', { text: 'Next:' });
  ui.nextScopeSel = el('select', {
    className: 'tuner-music-select',
    attrs: { 'aria-label': 'Shuffle and next scope', title: 'What Shuffle and Play next move through' },
    on: { change: () => {
      state.nextScope = ui.nextScopeSel.value === 'album' ? 'album' : 'all';
      syncTunerToggles(getState().settings);
    } },
  },
  el('option', { attrs: { value: 'all' }, text: 'All in source' }),
  el('option', { attrs: { value: 'album' }, text: 'This album' }));
  ui.nextScopeSel.value = state.nextScope;
  ui.nextScopeLabel.hidden = ui.nextScopeSel.hidden = true;
  filter.appendChild(ui.nextScopeLabel);
  filter.appendChild(ui.nextScopeSel);
  controls.appendChild(filter);
  const tools = el('div', { className: 'tuner-tools' });
  ui.viewButton = el('button', {
    className: 'icon-btn tuner-toggle tuner-view-button',
    attrs: {
      type: 'button', 'aria-label': 'View', title: 'View', 'aria-haspopup': 'dialog',
      'aria-controls': 'tuner-view-panel', popovertarget: 'tuner-view-panel',
    },
    text: '\u22ef',
  });
  const panel = el('div', {
    className: 'tuner-view-panel',
    attrs: { id: 'tuner-view-panel', popover: 'auto', role: 'dialog', 'aria-label': 'View' },
  });
  ui.stationsToggle = el('button', {
    className: 'icon-btn tuner-toggle',
    attrs: {
      type: 'button', 'aria-pressed': 'true', 'aria-label': 'Stations',
      title: 'Show or hide the station list', 'aria-controls': 'tuner-stations',
    },
    html: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d="M7 5h10M7 10h10M7 15h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="3" cy="5" r="1" fill="currentColor"/>
      <circle cx="3" cy="10" r="1" fill="currentColor"/>
      <circle cx="3" cy="15" r="1" fill="currentColor"/>
    </svg>`,
    on: {
      click: () => saveSettings({ tunerStations: getState().settings.tunerStations === false }),
      keydown: (event) => event.stopPropagation(),
    },
  });
  ui.stationsToggle.appendChild(el('span', { text: 'Stations' }));
  ui.stationsToggle.setAttribute('autofocus', '');
  panel.appendChild(ui.stationsToggle);
  ui.toneToggle = el('button', {
    className: 'icon-btn tuner-toggle tuner-tone-toggle',
    attrs: {
      type: 'button', 'aria-pressed': 'false', 'aria-label': 'Tone knobs',
      title: 'Show Bass, Treble and Loudness knobs',
    },
    html: `<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M13.34 5.63l-1.27 1.27 1.03 1.03 1.27-1.27A5.5 5.5 0 1 1 13.34 5.63Z"/>
      <circle cx="3" cy="15" r="0.9"/><circle cx="1.6" cy="9" r="0.9"/>
      <circle cx="4.3" cy="3.7" r="0.9"/><circle cx="10" cy="1.5" r="0.9"/>
      <circle cx="15.7" cy="3.7" r="0.9"/><circle cx="18.4" cy="9" r="0.9"/>
      <circle cx="17" cy="15" r="0.9"/>
    </svg>`,
    on: {
      click: () => saveSettings({ tunerToneKnobs: !getState().settings.tunerToneKnobs }),
      keydown: (event) => event.stopPropagation(),
    },
  });
  ui.toneToggle.appendChild(el('span', { text: 'Tone knobs' }));
  panel.appendChild(ui.toneToggle);
  if (TUNER_BACKGROUND_RELEASED) panel.appendChild(buildVizLevel());
  ui.cardSizeSelect = el('select', {
    attrs: { id: 'tuner-card-size' },
    on: { change: () => saveSettings({ tunerCardSize: ui.cardSizeSelect.value }) },
  }, ...TUNER_CARD_SIZES.map(value => el('option', { attrs: { value }, text: TUNER_CARD_SIZE_LABELS[value] })));
  ui.cardSizeSelect.value = state.cardSize;
  panel.appendChild(el('div', { className: 'tuner-card-size' },
    el('label', { attrs: { for: 'tuner-card-size' }, text: 'Card size' }), ui.cardSizeSelect));

  ui.shuffleToggle = el('button', {
    className: 'icon-btn tuner-toggle tuner-shuffle-toggle',
    attrs: {
      type: 'button', 'aria-pressed': 'false', 'aria-label': 'Shuffle',
      title: 'Shuffle stations and stops',
    },
    html: `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 6h3.2c1.2 0 2 .6 2.8 1.8l2 4.4c.8 1.2 1.6 1.8 2.8 1.8H17"/>
      <path d="M14.5 11.5L17 14l-2.5 2.5"/>
      <path d="M3 14h3.2c1.2 0 2-.6 2.8-1.8l.4-.8M11 8.6l.2-.4C12 6.8 12.8 6 14 6h3"/>
      <path d="M14.5 3.5L17 6l-2.5 2.5"/>
    </svg>`,
    on: {
      click: () => {
        if (isAudiobooksOnly(state.selectedBands)) return;
        const next = getState().settings.tunerShuffle !== true;
        saveSettings({ tunerShuffle: next });
        if (isOwnBand(state.band) && state.band !== 'audiobooks' && !isMixedBands()) setComputerShuffle(next);
      },
      keydown: (event) => event.stopPropagation(),
    },
  });
  ui.prevBtn = el('button', {
    className: 'icon-btn tuner-toggle',
    attrs: { type: 'button', 'aria-label': 'Play previous', title: 'Play previous station or stop' },
    html: `<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M15.5 4.8L10 10l5.5 5.2V4.8zM6.3 5h1.9v10H6.3z"/>
    </svg>`,
    on: { click: () => step(-1), keydown: (event) => event.stopPropagation() },
  });
  ui.nextBtn = el('button', {
    className: 'icon-btn tuner-toggle tuner-next-btn',
    attrs: {
      type: 'button', 'aria-label': 'Play next',
      title: 'Play next station or stop',
    },
    html: `<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M4.5 4.8L12.5 10l-8 5.2V4.8zM13.8 5h1.9v10h-1.9V5z"/>
    </svg>`,
    on: {
      click: () => advanceNext(),
      keydown: (event) => event.stopPropagation(),
    },
  });
  ui.openBrowserBtn = el('button', {
    className: 'btn tuner-open-browser-btn',
    text: 'Open in Browser',
    attrs: {
      type: 'button',
      title: 'Switch to the Browser tab to watch or interact with this page',
    },
    on: {
      click: () => {
        const currentStop = state.stations[state.index];
        const bState = getBrowserState();
        const url = (!getState().currentItem && bState.url) ? '' : (isWebBookmarkItem(currentStop) ? webItemUrl(currentStop) : '');
        openInBrowser(url);
      },
      keydown: (event) => event.stopPropagation(),
    },
  });
  ui.openBrowserBtn.hidden = true;
  ui.transport = el('div', { className: 'tuner-transport', attrs: { role: 'group', 'aria-label': 'Playback' } },
    ui.shuffleToggle, ui.prevBtn, ui.nextBtn, ui.openBrowserBtn);
  tools.appendChild(ui.transport);
  tools.appendChild(ui.viewButton);
  tools.appendChild(panel);
  controls.appendChild(tools);
  ui.receiverStation = el('strong', { className: 'tuner-receiver-station' });
  ui.playbackText = el('span', { className: 'tuner-receiver-program' });
  ui.receiverStatus = el('span', { className: 'tuner-receiver-status' });
  ui.receiverText = el('div', { className: 'tuner-receiver-text' }, ui.receiverStation, ui.playbackText);
  ui.receiverText.hidden = true;
  ui.receiverStatus.hidden = true;
  ui.playback = el('div', { className: 'tuner-playback' }, ui.receiverStatus, ui.receiverText);
  ui.playback.setAttribute('role', 'status');
  controls.appendChild(ui.playback);
  root.appendChild(controls);

  const stage = el('div', { className: 'tuner-stage' });
  ui.stage = stage;
  ui.placeholderArt = el('canvas', { attrs: { width: 112, height: 112, 'aria-hidden': 'true' } });
  ui.placeholderName = el('strong');
  ui.placeholderStatus = el('small');
  ui.placeholder = el('div', { className: 'tuner-picture-placeholder' },
    ui.placeholderArt, ui.placeholderName, ui.placeholderStatus);
  ui.placeholder.hidden = true;
  ui.pictureSlot = el('div', { className: 'tuner-picture-slot' }, ui.placeholder);
  ui.pictureSlot.hidden = true;
  stage.appendChild(ui.pictureSlot);
  const content = el('div', { className: 'tuner-list-content', attrs: { role: 'presentation' } });
  ui.list = el('div', {
    className: 'tuner-station-list',
    attrs: { id: 'tuner-stations', tabindex: '-1', role: 'listbox', 'aria-label': 'Stations' },
  }, content);
  ui.empty = el('div', { className: 'tuner-empty', attrs: { role: 'status' } });
  ui.status = el('div', { className: 'tuner-list-caption', attrs: { role: 'status', 'aria-live': 'polite' } });
  ui.listColumn = el('div', { className: 'tuner-station-column' }, ui.list, ui.empty, ui.status);
  ui.listColumn.hidden = true;
  ui.listHeight = 0;
  ui.stationList = mountTunerStationList(ui.list, content, {
    makeOption: makeStationOption,
    tune(index, { pointer = false } = {}) {
      chooseManually();
      state.rotationDeg = restingRotation(index);
      applyRotation({ pointer });
      void tuneCurrent({ pointer });
    },
    onRender: () => { if (cardPictures()) cardArt.commit(); },
    onScroll: () => { if (cardPictures()) cardArt.poke(); },
  });
  ui.listContent = content;
  subs.push(bindTunerPlaylistNames(content));
  stage.appendChild(ui.listColumn);
  const dialWrap = el('div', { className: 'tuner-dial' });
  ui.dialWrap = dialWrap;
  dialWrap.innerHTML = buildDialSvg();
  ui.dialBody = dialWrap.querySelector('.dial-body');
  ui.unbindDial = bindDialEvents(dialWrap);

  const freq = el('div', { className: 'tuner-frequency' });
  ui.freqNum = el('div', { className: 'freq-num', text: '\u2014' });
  ui.freqUnit = el('div', { className: 'freq-unit', text: '' });
  ui.stationName = el('div', { className: 'station-name', text: state.loading ? 'Loading\u2026' : 'No station' });
  freq.appendChild(ui.freqNum);
  freq.appendChild(ui.freqUnit);
  freq.appendChild(ui.stationName);
  dialWrap.appendChild(freq);
  const needle = dialWrap.querySelector('.tuner-dial-needle');
  ui.fitReadout = () => fitDialReadout(dialWrap, freq, needle);

  stage.appendChild(dialWrap);
  root.appendChild(stage);

  // Keyboard
  root.addEventListener('keydown', (e) => {
    // The Visualizer strength stepper has its own arrow keys, Enter and Space.
    if (e.target.closest?.('button, select')) return;
    if (ui.vizLevel?.contains?.(e.target)) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      chooseManually();
      void tuneCurrent();
    }
  });

  return root;
}

/** How strongly the Visualizer shows behind the Tuner: down, the level
 *  (0-100, the layer's opacity in percent) and up, the player bar's volume
 *  stepper in a row (lib/volume-stepper.js: a click 1, held repeats, the
 *  wheel 2 a notch, arrow keys). 0 is the Settings switch off; up from 0
 *  turns it on (lib/tuner-background.js tunerBackgroundLevelPatch). */
function buildVizLevel() {
  const chevron = (d) => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const down = el('button', {
    className: 'volume-step',
    attrs: { type: 'button', 'aria-label': 'Visualizer behind the Tuner fainter', title: 'Fainter' },
    html: chevron('M2 3.5 5 6.5 8 3.5'),
  });
  const readout = el('output', { className: 'volume-led', attrs: { 'aria-live': 'polite' } });
  const up = el('button', {
    className: 'volume-step',
    attrs: { type: 'button', 'aria-label': 'Visualizer behind the Tuner stronger', title: 'Stronger' },
    html: chevron('M2 6.5 5 3.5 8 6.5'),
  });
  const group = el('div', {
    className: 'volume-stepper is-row',
    attrs: { role: 'group', 'aria-label': 'Visualizer behind the Tuner' },
  }, down, readout, up);
  // It can take focus (not in the Tab order; the buttons are): a click on
  // the label or the number leaves the keys here. Without it the click put
  // focus on the Tuner itself, and the arrow keys then changed the station
  // instead of the level.
  const wrap = el('div', { className: 'tuner-viz-level', attrs: { tabindex: '-1' } },
    el('span', { className: 'tuner-viz-level-label', text: 'Visualizer:', attrs: { 'aria-hidden': 'true' } }),
    group);
  ui.vizLevel = wrap;
  ui.vizLevelGroup = group;
  ui.vizLevelReadout = readout;
  // Keys and the wheel anywhere on it, the label too.
  subs.push(bindVolumeStepper({
    group: wrap, down, up,
    getVolume: () => tunerBackgroundShownLevel(getState().settings),
    setVolume: (level) => {
      const patch = tunerBackgroundLevelPatch(getState().settings, level);
      if (patch) saveSettings(patch);
    },
  }));
  syncVizLevel();
  return wrap;
}

/** The stepper shows the saved state (it changes here or in Settings). */
function syncVizLevel(settings = getState().settings) {
  if (!ui.vizLevelReadout) return;
  const level = tunerBackgroundShownLevel(settings);
  const text = String(level);
  if (ui.vizLevelReadout.textContent !== text) ui.vizLevelReadout.textContent = text;
  ui.vizLevelReadout.setAttribute('aria-label', level ? `Visualizer behind the Tuner ${level}` : 'Visualizer behind the Tuner off');
  ui.vizLevel.classList.toggle('is-off', level === 0);
  const when = settings.visualizerNoticeSeen === true
    ? 'shown during music, TV, or video playback'
    : 'shown during music, TV, or video playback after accepting the flashing notice in the Visualizer tab';
  ui.vizLevelGroup.title = level
    ? `Visualizer behind the Tuner: ${level} of 100 (0 turns it off), ${when}`
    : `Visualizer behind the Tuner: off. Up turns it on, ${when}`;
}

/** Angle the knob rests at for a place in the list: 12 degrees per station,
 *  so the first station is always back at the top. Without this, going
 *  round a list whose length is not a multiple of 30, or letting go of a
 *  drag between two stations, left the marker at an arbitrary angle. */
export function restingRotation(index) {
  return Math.max(0, index) * 12;
}

/** A dial holding one station (or none) has nowhere to turn to. */
export function dialCanTurn(count) {
  return count > 1;
}

function bindDialEvents(wrap) {
  let dragging = false;
  let moved = false;
  let lastAngle = 0;
  let downIndex = 0;
  const wheelPool = { px: 0 };

  function angleFromEvent(e) {
    const rect = wrap.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX ?? e.touches?.[0]?.clientX) - cx;
    const dy = (e.clientY ?? e.touches?.[0]?.clientY) - cy;
    return Math.atan2(dy, dx) * 180 / Math.PI;
  }

  function onDown(e) {
    if (e.button > 0 || !dialCanTurn(state.stations.length)) return;
    dragging = true;
    moved = false;
    downIndex = state.index;
    wrap.classList.add('dragging');
    lastAngle = angleFromEvent(e);
    e.preventDefault();
  }
  function onMove(e) {
    if (!dragging || !dialCanTurn(state.stations.length)) return;
    const a = angleFromEvent(e);
    const turn = dialTurn(lastAngle, a);
    if (!turn) return;
    if (!moved) {
      chooseManually({ cancelDrag: false });
      turning = moved = true;
    }
    state.rotationDeg += turn;
    lastAngle = a;
    applyRotation();
  }
  // Mouse wheel: one station per notch. The dial moves at once, but the
  // station is only tuned when the wheel rests, so a fast scroll does not
  // start and abandon a stream for every station it passes.
  function onWheel(e) {
    if (state.stations.length === 0) return;
    // Ctrl + wheel (or a touchpad pinch) is the window's zoom: left alone.
    if (e.ctrlKey) return;
    e.preventDefault();
    if (!dialCanTurn(state.stations.length)) return;
    const steps = wheelSteps(wheelPool, e);
    if (steps === 0) return;
    chooseManually();
    state.rotationDeg = (state.index + steps) * 12;
    applyRotation();
    settleDial();
    scheduleTune({ scroll: false });
  }
  function onUp(event) {
    if (!dragging) return;
    dragging = false;
    wrap.classList.remove('dragging');
    if (!moved) return;
    if (event.type === 'touchcancel') {
      turning = false;
      showSelection(downIndex);
      return;
    }
    settleDial();
    turning = false;
    if (state.index !== downIndex) scheduleTune();
  }

  wrap.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  wrap.addEventListener('wheel', onWheel, { passive: false });
  wrap.addEventListener('touchstart', onDown, { passive: false });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onUp);
  window.addEventListener('touchcancel', onUp);

  ui.cancelDial = () => {
    dragging = false;
    wrap.classList.remove('dragging');
  };
  // Return cleanup so the mode tear-down can detach.
  return () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('touchmove', onMove);
    window.removeEventListener('touchend', onUp);
    window.removeEventListener('touchcancel', onUp);
  };
}

function applyRotation({ pointer = false } = {}) {
  if (!ui.dialBody) return;
  if (!pointer) ui.stationList?.clearPointerSelection();
  ui.dialBody.setAttribute('transform', `rotate(${state.rotationDeg} 200 200)`);
  if (state.stations.length === 0) return;
  const degPerStation = 12;
  let idx = Math.round(state.rotationDeg / degPerStation) % state.stations.length;
  if (idx < 0) idx += state.stations.length;
  state.index = idx;
  updateFrequencyDisplay();
}

/** Bring the knob to its resting angle for the current station. */
function settleDial() {
  if (state.stations.length === 0) return;
  state.rotationDeg = restingRotation(state.index);
  ui.dialBody?.setAttribute('transform', `rotate(${state.rotationDeg} 200 200)`);
}

function updateFrequencyDisplay() {
  const s = state.stations[state.index] || followed;
  if (!s) {
    ui.freqNum.textContent = '\u2014';
    ui.freqUnit.textContent = '';
    ui.stationName.textContent = state.loading ? 'Loading\u2026' : 'No station';
    ui.stationName.removeAttribute('title');
    ui.fitReadout();
    return;
  }
  ui.freqNum.textContent = formatDialChannel(state.index);
  ui.freqUnit.textContent = state.index >= 0 ? formatDialChannelCount(state.stations.length) : '';
  // Only the name: the knob has little room. The source stays on the
  // station's option in the list: its second line (so also the option's
  // accessible name) and its tooltip.
  if (s.entries) setDialStationName(ui.stationName, (stopSaved(s) ? '\u2605\u00a0' : '') + s.title);
  else setDialStationName(ui.stationName, `${isFavorite(s.id) ? '\u2605\u00a0' : ''}${s.title}`);
  // A long name ends in an ellipsis on the dial; the whole name on hover.
  ui.stationName.setAttribute('title', s.title || '');
  ui.fitReadout();
}

function liveSources(band = state.band) {
  return SOURCES.filter((source) => (
    source.types.includes(band)
    && source.capabilities.some((capability) => capability === 'live' || capability.startsWith('live '))
    && getState().settings.enabledSources[source.id] !== false
  ));
}

function enabledSignature(settings = getState().settings) {
  return SOURCES.map((source) => (
    settings.enabledSources[source.id] === false ? '0' : '1'
  )).join('');
}

function contentAwareLiveSourceIds() {
  return new Set(liveSources()
    .filter((source) => source.capabilities.includes('content ratings'))
    .map((source) => source.id));
}

const FAVORITES = 'favorites';
const FAVORITE_GROUP_PREFIX = 'favgroup:';
const WEB_BOOKMARKS_SOURCE = 'bookmarks';
let webBookmarks = [];

function normalizeUrlKey(raw) {
  return webUrlComparisonKey(raw);
}

function webFavoriteStops(favorites = getState().favorites, { settings = getState().settings, groupId = '' } = {}) {
  const seen = new Set();
  const groups = groupId ? favoriteGroupsSnapshot() : null;
  const matches = favoritesInDisplayOrder(favorites, settings).filter((item) => (
    item?.id && isWebBookmarkItem(item) && webItemUrl(item)
    && (!groups || groups.inGroup(item.id, groupId))
    && !seen.has(item.id) && seen.add(item.id)
  ));
  const { names } = favoriteNamesSnapshot();
  return filterContentItems(matches, settings).map((item) => withFavoriteName(item, names));
}

export function mixedFavoriteStops(
  favorites = getState().favorites,
  { settings = getState().settings, groupId = '', computerItems = getComputerLibrary().items } = {},
) {
  const seen = new Set();
  const groups = groupId ? favoriteGroupsSnapshot() : null;
  const allowComputer = hasLocalMediaTab(settings);
  const allowBrowser = isTabShown('browser', settings);
  const matches = favoritesInDisplayOrder(favorites, settings).filter((item) => {
    if (!item?.id || seen.has(item.id)) return false;
    if (isWebBookmarkItem(item) && (!allowBrowser || !webItemUrl(item))) return false;
    if ((item.source === 'computer' || isComputerFavoriteId(item.id)) && !allowComputer) return false;
    if (groups) {
      if (groupId === UNCATEGORIZED) {
        if (groups.groupsOf(item.id).length > 0) return false;
      } else if (!groups.inGroup(item.id, groupId)) {
        return false;
      }
    }
    seen.add(item.id);
    return true;
  });
  const { names } = favoriteNamesSnapshot();
  const titleSource = videoTitleSource(settings);
  return filterContentItems(matches, settings).map((item) => {
    const named = withFavoriteName(item, names);
    if (named.source === 'computer' || isComputerFavoriteId(named.id)) {
      return mixedComputerFavoriteStop(named, computerItems, { titleSource });
    }
    return named;
  });
}

function hasFavoritesBand() {
  return mixedFavoriteStops(getState().favorites, { settings: getState().settings }).length > 0;
}

function webBookmarkStops() {
  return webBookmarks
    .filter((bm) => bm?.url)
    .map((bm) => makeBrowserFavoriteItem({
      title: bm.title || bm.url,
      url: bm.url,
      artwork: bm.artwork || '',
      category: bm.category || 'Web',
    }))
    .filter(Boolean);
}

function activeBrowserStop() {
  if (getState().currentItem) return null;
  const bState = getBrowserState();
  if (!bState?.url) return null;
  if (!isBrowserLeadingBar() && bState.playing_audio !== true) return null;
  return makeLiveBrowserItem(bState);
}

function webStopsForFilter(sourceFilter = state.sourceFilter) {
  const groupId = favoriteGroupSource(sourceFilter);
  if (groupId) return webFavoriteStops(getState().favorites, { settings: getState().settings, groupId });
  if (sourceFilter === FAVORITES) return webFavoriteStops(getState().favorites, { settings: getState().settings });
  if (sourceFilter === WEB_BOOKMARKS_SOURCE) return webBookmarkStops();
  const favs = webFavoriteStops(getState().favorites, { settings: getState().settings });
  const seenUrls = new Set(favs.map((it) => normalizeUrlKey(webItemUrl(it))));
  const extras = webBookmarkStops().filter((it) => !seenUrls.has(normalizeUrlKey(webItemUrl(it))));
  const list = [...favs, ...extras];
  const live = activeBrowserStop();
  const liveKey = live ? normalizeUrlKey(webItemUrl(live)) : '';
  if (live && liveKey && !list.some((it) => normalizeUrlKey(webItemUrl(it)) === liveKey)) {
    return [live, ...list];
  }
  return list;
}

function webFavoriteGroups(favorites = getState().favorites) {
  const webFavs = favorites.filter(isWebBookmarkItem);
  const { counts } = favoriteGroupCounts(webFavs);
  return favoriteGroupsSnapshot().groups.filter((group) => (counts.get(group.id) || 0) > 0);
}

function hasWebStops() {
  return getState().favorites.some(isWebBookmarkItem) || webBookmarks.length > 0 || Boolean(activeBrowserStop());
}

/** "My favorites" or one of its categories: starred stations only, no network. */
function isFavoritesSource(value) {
  return value === FAVORITES || String(value || '').startsWith(FAVORITE_GROUP_PREFIX);
}

function favoriteGroupSource(value = state.sourceFilter) {
  return String(value || '').startsWith(FAVORITE_GROUP_PREFIX) ? value.slice(FAVORITE_GROUP_PREFIX.length) : '';
}

/** The categories offered on the Source list: those holding at least one
 *  favorite (of any band), in the order they were made. */
export function tunerFavoriteGroups(favorites = getState().favorites) {
  const { counts } = favoriteGroupCounts((favorites || []).filter((item) => !isWebBookmarkItem(item)));
  return favoriteGroupsSnapshot().groups.filter((group) => (counts.get(group.id) || 0) > 0);
}

/** The Source choice to keep: a category that was deleted or has no
 *  favorites left falls back to "My favorites"; anything else stays. */
export function keptFavoriteSource(value, favorites = getState().favorites) {
  const groupId = favoriteGroupSource(value);
  if (!groupId) return value;
  return tunerFavoriteGroups(favorites).some((group) => group.id === groupId) ? value : FAVORITES;
}

function reconcileFavoriteGroupSource() {
  state.sourceFilter = keptFavoriteSource(state.sourceFilter);
}

function rebuildSourceSelect() {
  if (isMixedBands()) {
    rebuildMixedSourceSelect();
    return;
  }
  const own = isOwnBand(state.band);
  const web = isWebBand(state.band);
  const favBand = isFavoritesBand(state.band);
  const isMusic = state.band === 'music';
  ui.countrySel.hidden = own || web || favBand;
  if (ui.musicViewSel) {
    ui.musicViewLabel.hidden = ui.musicViewSel.hidden = !isMusic;
    ui.musicViewSel.value = state.musicView;
  }
  if (ui.nextScopeSel) {
    const showScope = isMusic && state.musicView === 'albums';
    ui.nextScopeLabel.hidden = ui.nextScopeSel.hidden = !showScope;
    ui.nextScopeSel.value = state.nextScope;
  }
  if (favBand) {
    const allStops = mixedFavoriteStops(getState().favorites, { settings: getState().settings });
    const { counts, none } = favoriteGroupCounts(allStops);
    const groups = favoriteGroupsSnapshot().groups.filter((group) => (counts.get(group.id) || 0) > 0);
    const validGroup = groups.some((g) => FAVORITE_GROUP_PREFIX + g.id === state.sourceFilter);
    const validUncat = state.sourceFilter === FAVORITE_GROUP_PREFIX + UNCATEGORIZED && groups.length > 0 && none > 0;
    if (state.sourceFilter !== 'all' && !validGroup && !validUncat) {
      state.sourceFilter = 'all';
    }
    ui.sourceSel.innerHTML = '';
    ui.sourceSel.appendChild(el('option', { attrs: { value: 'all' }, text: `\u2605 All favorites (${allStops.length})` }));
    for (const group of groups) {
      ui.sourceSel.appendChild(el('option', {
        attrs: { value: FAVORITE_GROUP_PREFIX + group.id, title: group.name },
        text: `\u2605 ${group.name} (${counts.get(group.id) || 0})`,
      }));
    }
    if (groups.length > 0 && none > 0) {
      ui.sourceSel.appendChild(el('option', {
        attrs: { value: FAVORITE_GROUP_PREFIX + UNCATEGORIZED },
        text: `Uncategorized (${none})`,
      }));
    }
    ui.sourceSel.value = state.sourceFilter;
    return;
  }
  if (web) {
    const groups = webFavoriteGroups();
    const validGroup = groups.some((g) => FAVORITE_GROUP_PREFIX + g.id === state.sourceFilter);
    if (!['all', FAVORITES, WEB_BOOKMARKS_SOURCE].includes(state.sourceFilter) && !validGroup) {
      state.sourceFilter = 'all';
    }
    ui.sourceSel.innerHTML = '';
    ui.sourceSel.appendChild(el('option', { attrs: { value: 'all' }, text: `All saved web (${webStopsForFilter('all').length})` }));
    ui.sourceSel.appendChild(el('option', { attrs: { value: FAVORITES }, text: `\u2605 My web favorites (${webStopsForFilter(FAVORITES).length})` }));
    for (const group of groups) {
      ui.sourceSel.appendChild(el('option', {
        attrs: { value: FAVORITE_GROUP_PREFIX + group.id, title: group.name },
        text: `\u2605 ${group.name}`,
      }));
    }
    if (webBookmarks.length > 0) {
      ui.sourceSel.appendChild(el('option', { attrs: { value: WEB_BOOKMARKS_SOURCE }, text: `Browser quick-launch (${webBookmarks.length})` }));
    }
    ui.sourceSel.value = state.sourceFilter;
    return;
  }
  const sources = own ? [] : liveSources();
  if (own && favoriteGroupSource() && !ownFavoriteGroups(state.band).some((group) => group.id === favoriteGroupSource())) {
    state.sourceFilter = FAVORITES;
  }
  if (!own) reconcileFavoriteGroupSource();
  if (state.sourceFilter !== 'all' && !isFavoritesSource(state.sourceFilter)
      && !sources.some(({ id }) => id === state.sourceFilter)) {
    state.sourceFilter = 'all';
  }
  ui.sourceSel.innerHTML = '';
  ui.sourceSel.appendChild(el('option', { attrs: { value: 'all' }, text: own ? `All (${ownStopView(state.band, false).stations.length})` : 'All live sources' }));
  ui.sourceSel.appendChild(el('option', { attrs: { value: FAVORITES }, text: own ? `\u2605 My favorites (${ownStopView(state.band, true).stations.length})` : '\u2605 My favorites' }));
  for (const group of own ? ownFavoriteGroups(state.band) : tunerFavoriteGroups()) {
    ui.sourceSel.appendChild(el('option', {
      attrs: { value: FAVORITE_GROUP_PREFIX + group.id, title: group.name }, text: `\u2605 ${group.name}`,
    }));
  }
  for (const source of sources) {
    ui.sourceSel.appendChild(el('option', { attrs: { value: source.id }, text: source.displayName }));
  }
  ui.sourceSel.value = state.sourceFilter;
}

/** The categories holding a favorite in any of the chosen bands, in the
 *  order they were made. */
function mixedFavoriteGroupsOf(bands) {
  const ids = new Set();
  const { favorites, settings } = getState();
  for (const band of bands) {
    let groups;
    if (isOwnBand(band)) groups = ownFavoriteGroups(band);
    else if (isWebBand(band)) groups = webFavoriteGroups();
    else {
      const { counts } = favoriteGroupCounts(favoriteStations(favorites, { band, country: state.country, settings }));
      groups = favoriteGroupsSnapshot().groups.filter((group) => (counts.get(group.id) || 0) > 0);
    }
    for (const group of groups) ids.add(group.id);
  }
  return favoriteGroupsSnapshot().groups.filter((group) => ids.has(group.id));
}

/** The controls for a mix: Country for the live bands, Show for Music, no
 *  Next (it moves along the whole mixed dial), and a Source list of the
 *  whole mix, My favorites and the categories with a favorite in it. */
function rebuildMixedSourceSelect() {
  const bands = state.selectedBands;
  ui.countrySel.hidden = !bands.some(isLiveBand);
  if (ui.musicViewSel) {
    ui.musicViewLabel.hidden = ui.musicViewSel.hidden = !bands.includes('music');
    ui.musicViewSel.value = state.musicView;
  }
  if (ui.nextScopeSel) ui.nextScopeLabel.hidden = ui.nextScopeSel.hidden = true;
  const groups = mixedFavoriteGroupsOf(bands);
  if (!isFavoritesSource(state.sourceFilter)) state.sourceFilter = 'all';
  else if (favoriteGroupSource() && !groups.some((group) => group.id === favoriteGroupSource())) state.sourceFilter = FAVORITES;
  ui.sourceSel.innerHTML = '';
  ui.sourceSel.appendChild(el('option', { attrs: { value: 'all' }, text: 'All selected sources' }));
  ui.sourceSel.appendChild(el('option', { attrs: { value: FAVORITES }, text: '\u2605 My favorites' }));
  for (const group of groups) {
    ui.sourceSel.appendChild(el('option', {
      attrs: { value: FAVORITE_GROUP_PREFIX + group.id, title: group.name }, text: `\u2605 ${group.name}`,
    }));
  }
  ui.sourceSel.value = state.sourceFilter;
}

function renderStationCaption() {
  if (!ui.status) return;
  const count = state.stations.length;
  if (isMixedBands()) {
    const groupName = favoriteGroupsSnapshot().nameOf(favoriteGroupSource());
    const label = mixedStopsCaption({
      count, bands: state.selectedBands, favorites: isFavoritesSource(state.sourceFilter), groupName,
      loadingMore: !isFavoritesSource(state.sourceFilter) && (state.loading || growthActiveSources.size > 0),
    });
    setStationCaption(label, label);
    return;
  }
  if (isFavoritesBand(state.band)) {
    const groupId = favoriteGroupSource();
    const groupName = groupId === UNCATEGORIZED ? 'Uncategorized' : favoriteGroupsSnapshot().nameOf(groupId);
    const label = groupName
      ? `${count} favorite${count === 1 ? '' : 's'} in ${groupName}`
      : `${count} favorite${count === 1 ? '' : 's'} across all sources`;
    setStationCaption(label, label);
    return;
  }
  if (isWebBand(state.band)) {
    const groupName = favoriteGroupsSnapshot().nameOf(favoriteGroupSource());
    const label = groupName
      ? `${count} web favorite${count === 1 ? '' : 's'} in ${groupName}`
      : state.sourceFilter === FAVORITES
        ? `${count} web favorite${count === 1 ? '' : 's'}`
        : state.sourceFilter === WEB_BOOKMARKS_SOURCE
          ? `${count} quick-launch site${count === 1 ? '' : 's'}`
          : `${count} saved web stop${count === 1 ? '' : 's'}`;
    setStationCaption(label, label);
    return;
  }
  if (isOwnBand(state.band)) {
    const noun = state.band === 'audiobooks' ? 'book'
      : state.band === 'videos' ? 'video'
        : state.musicView === 'songs' ? 'song' : 'stop';
    const groupName = favoriteGroupsSnapshot().nameOf(favoriteGroupSource());
    const text = groupName
      ? `${count} favorite ${noun}${count === 1 ? '' : 's'} in ${groupName}`
      : `${count} ${state.sourceFilter === FAVORITES ? 'favorite ' : ''}${noun}${count === 1 ? '' : 's'}`;
    const button = ui.bandSwitch.querySelector(`[data-band="${state.band}"]`);
    button.title = text;
    setStationCaption(text, text);
    return;
  }
  if (isFavoritesSource(state.sourceFilter)) {
    const groupName = favoriteGroupsSnapshot().nameOf(favoriteGroupSource());
    const { text, title } = favoriteStationCaption(count, getState().favorites, {
      band: state.band, country: state.country, settings: getState().settings, groupId: favoriteGroupSource(), groupName,
    });
    setStationCaption(text, title);
    return;
  }
  const status = {
    count,
    noun: state.band === 'radio' ? 'stations' : 'channels',
    sourceStates: state.sourceStates,
    loading: state.loading,
    sourceCount: chosenLiveSourceCount(),
  };
  const growing = !state.loading && growthActiveSources.size > 0;
  const suffix = growing ? ' \u00b7 loading more\u2026' : '';
  setStationCaption(liveStatusText({ ...status, compact: true }) + suffix, liveStatusText(status) + suffix);
}

function setStationCaption(text, title) {
  ui.status.title = title;
  if (ui.status.textContent !== text) ui.status.textContent = text;
}

/** How many live sources the chosen source filter asks. */
function chosenLiveSourceCount() {
  return liveSources().filter((source) => state.sourceFilter === 'all' || source.id === state.sourceFilter).length;
}

/** The only way the station list changes, so the dial's hover glow
 *  (`can-turn`) always matches whether the wheel can turn it. */
function setStations(stations) {
  state.stations = stations;
  ui.dialWrap?.classList.toggle('can-turn', dialCanTurn(stations.length));
}

/** Append newly paged stations to the end of the dial without moving the
 *  user's current channel, scroll position, or playback. */
function appendLiveStations(sourceId, incoming) {
  const seen = new Set(state.stations.map((item) => item?.id).filter(Boolean));
  const added = [];
  for (const item of incoming || []) {
    if (!item?.id || !state.selectedBands.includes(item.type) || item.delivery !== 'live') continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    added.push(item);
  }
  if (!added.length) return 0;
  // A mix remembers what grew, so the mixed list built again later has it too.
  if (isMixedBands()) {
    for (const item of added) {
      const key = `${item.type}:${sourceId}`;
      const known = mixedLive.get(key);
      if (known) known.push(item);
      else mixedLive.set(key, [item]);
    }
  }
  setStations([...state.stations, ...added]);
  syncBrokenNextVisibility();
  const prevStatus = state.sourceStates.get(sourceId);
  if (prevStatus) {
    const sourceTotal = state.stations.filter((item) => item.source === sourceId).length;
    state.sourceStates.set(sourceId, { ...prevStatus, count: sourceTotal });
  }
  if (ui.stationList && ui.listHeight) {
    ui.stationList.append(state.stations);
  } else {
    renderStationList();
  }
  updateFrequencyDisplay();
  renderStationCaption();
  return added.length;
}

function seedCachedLiveStations(candidates, selectedId) {
  const seeded = [];
  const seen = new Set();
  const settings = getState().settings;
  for (const source of candidates) {
    const cached = cachedLiveSourceItems(source.id, {
      band: state.band,
      country: state.country,
      settings,
    });
    if (!cached.length) continue;
    for (const item of cached) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      seeded.push(item);
    }
    state.sourceStates.set(source.id, { state: 'loading', count: cached.length, refreshing: true });
  }
  if (!seeded.length) return false;
  setStations(seeded);
  state.index = keptStationIndex(state.stations, followed?.id || selectedId);
  showSelection();
  return true;
}

function scheduleSourceGrowth(gen, source) {
  if (gen !== state.loadGen || !PAGED_LIVE_SOURCES.has(source.id)) return;
  const cursorState = pagedCursors.get(source.id);
  if (!cursorState || cursorState.exhausted) {
    growthActiveSources.delete(source.id);
    renderStationCaption();
    return;
  }
  growthActiveSources.add(source.id);
  if (!growthAbort || growthAbort.signal.aborted) growthAbort = new AbortController();
  const signal = growthAbort.signal;
  const runStep = async () => {
    growthTimers.delete(source.id);
    if (gen !== state.loadGen || signal.aborted) return;
    if (globalThis.document?.visibilityState === 'hidden') {
      const onVis = () => {
        if (globalThis.document?.visibilityState !== 'hidden') {
          globalThis.document.removeEventListener('visibilitychange', onVis);
          scheduleSourceGrowth(gen, source);
        }
      };
      globalThis.document.addEventListener('visibilitychange', onVis, { signal });
      return;
    }
    const country = state.country;
    // The band this source is on the dial for (a mix may have it beside others).
    const band = source.types.find((type) => state.selectedBands.includes(type)) || state.band;
    const cur = pagedCursors.get(source.id);
    if (!cur || cur.exhausted) {
      growthActiveSources.delete(source.id);
      renderStationCaption();
      return;
    }
    try {
      const page = await catalogScheduler.enqueue({
        sourceId: source.id,
        key: `tuner-grow:${gen}:${band}:${country || 'all'}`,
        priority: CATALOG_PRIORITY.BACKGROUND,
        signal,
        task: ({ signal: taskSignal }) => browsePageOne(source.id, {
          limit: source.id === 'iptv-org' ? 240 : LIBRARY_PAGE_SIZE,
          country: country || undefined,
          cursor: cur.cursor,
          signal: taskSignal,
        }),
      });
      if (gen !== state.loadGen || signal.aborted) return;
      if (!country) syncPagedItemsToLibrary(source.id, page);
      const nextCursor = page.cursor ?? null;
      const stuck = !page.exhausted && JSON.stringify(nextCursor) === JSON.stringify(cur.cursor);
      const exhausted = page.exhausted === true || stuck;
      pagedCursors.set(source.id, { cursor: nextCursor, exhausted });
      const liveItems = (page.items || []).filter((item) => (
        item?.delivery === 'live' && item.type === band
        && (!country || String(item.country || '').toUpperCase() === country)
      ));
      appendLiveStations(source.id, liveItems);
      if (exhausted) {
        growthActiveSources.delete(source.id);
        renderStationCaption();
      } else {
        scheduleSourceGrowth(gen, source);
      }
    } catch (err) {
      if (gen !== state.loadGen || signal.aborted) return;
      if (err?.name !== 'AbortError') {
        const waitMs = catalogScheduler.declaredCooldownRemainingMs(source.id);
        if (waitMs > 0 && waitMs <= 60_000) {
          growthTimers.set(source.id, setTimeout(() => { void runStep(); }, waitMs + 250));
          return;
        }
      }
      growthActiveSources.delete(source.id);
      renderStationCaption();
    }
  };
  const baseGap = source.id === 'iptv-org' ? 40 : 350;
  const cooldown = catalogScheduler.declaredCooldownRemainingMs(source.id);
  const delay = Math.max(baseGap, cooldown > 0 ? cooldown + 250 : 0);
  if (growthTimers.has(source.id)) clearTimeout(growthTimers.get(source.id));
  growthTimers.set(source.id, setTimeout(() => { void runStep(); }, delay));
  renderStationCaption();
}

/** Put one source's stations on the dial without moving the user's place. */
function publishStations(sourceId, items, fallbackId = '') {
  const keepId = followed?.id || state.stations[state.index]?.id || fallbackId;
  setStations(mergeSourceItems(state.stations, sourceId, items, state.band));
  if (followed?.source === sourceId && !state.stations.some(item => item.id === followed.id)) {
    const generation = state.loadGen;
    followPlayback();
    if (generation !== state.loadGen) return;
  }
  const kept = keepId ? state.stations.findIndex((item) => item.id === keepId) : -1;
  state.index = kept >= 0 ? kept : Math.min(state.index, Math.max(0, state.stations.length - 1));
  showSelection();
  renderStationCaption();
}

/** True when `station` is the item the player is playing right now. */
export function alreadyPlaying(station, appState) {
  return Boolean(station?.id && appState?.isPlaying && appState.currentItem?.id === station.id);
}

function isAlbumOnlyScope() {
  return !isMixedBands() && state.band === 'music' && state.musicView === 'albums' && state.nextScope === 'album';
}

function advanceEndedQueue({ queue, item }) {
  if (!queue || getState().mode !== 'tuner' || turning || followed?.id !== item?.id
      || !(isFavoritesBand(state.band) || isMixedBands() || (isOwnBand(state.band) && state.band !== 'audiobooks'))
      || isAlbumOnlyScope() || state.stations.length < 2) return;
  const index = stationPosition(item);
  if (index < 0) return;
  if (index !== state.index) showSelection(index);
  advanceNext({ automatic: true });
}

function advanceNext({ automatic = false } = {}) {
  if (state.stations.length === 0) return;
  const shuffled = tunerShuffleActive(getState().settings);
  if (isAlbumOnlyScope()) {
    const queue = computerQueueState();
    const currentStop = state.stations[state.index];
    const inCurrentStop = queue && currentStop?.entries?.length > 1
      && ownView?.positions.get(getState().currentItem?.id) === state.index;
    if (inCurrentStop) {
      if (queue.entries[queue.index + 1]) {
        moveComputerQueue(1)?.catch(() => {});
        return;
      }
      if (!automatic) {
        const entries = currentStop.entries.filter(availableEntry);
        if (entries.length) {
          const nextIdx = shuffled && entries.length > 1 ? Math.floor(Math.random() * entries.length) : 0;
          playComputerEntries(entries, nextIdx, { startAt: 0, shuffle: shuffled, tunerOrigin: { band: state.band, stopId: currentStop.id } }).catch(() => {});
        }
      }
      return;
    }
    if (automatic) return;
  }
  if (!dialCanTurn(state.stations.length)) {
    if (!automatic) {
      chooseManually();
      showSelection(0);
      scheduleTune({ restart: false });
    }
    return;
  }
  if (shuffled) {
    const nextIdx = shuffleBag.pickIndex(state.stations, state.index);
    if (nextIdx < 0) return;
    chooseManually();
    state.rotationDeg = restingRotation(nextIdx);
    applyRotation();
    settleDial();
    scheduleTune({ scroll: true });
    return;
  }
  chooseManually();
  state.rotationDeg = (state.index < 0 ? 0 : state.index + 1) * 12;
  applyRotation();
  settleDial();
  scheduleTune({ scroll: true });
}

function step(dir) {
  if (state.stations.length === 0) return;
  chooseManually();
  // One station: the dial stays put. Start it if it is not playing, but
  // never spin the dial or restart the stream for a "change" to itself.
  if (!dialCanTurn(state.stations.length)) {
    showSelection(0);
    scheduleTune({ restart: false });
    return;
  }
  state.rotationDeg = (state.index < 0 ? (dir > 0 ? 0 : -1) : state.index + dir) * 12;
  applyRotation();
  settleDial();
  scheduleTune({ scroll: false });
}

async function tuneCurrent({ restart = true, pointer = false, stopId } = {}) {
  turning = false;
  queuedStopId = '';
  // A source or library update can move the stop while the dial settles.
  const indexOnDial = stopId ? state.stations.findIndex((station) => station.id === stopId) : state.index;
  const s = state.stations[indexOnDial];
  if (!s) return;
  if (indexOnDial !== state.index) showSelection(indexOnDial);
  if (!pointer) ui.stationList?.clearPointerSelection();
  if (isWebBookmarkItem(s) && webItemUrl(s)) {
    const targetUrl = webItemUrl(s);
    const bState = getBrowserState();
    if (!restart && !getState().currentItem && bState.playing_audio === true
        && normalizeUrlKey(bState.url) === normalizeUrlKey(targetUrl)) {
      renderStationList();
      return;
    }
    const start = pendingStart = { itemId: s.id, stopId: s.id };
    shuffleBag.mark(s.id);
    if (getState().currentItem) stopNativePlayer();
    releaseTunerVideoSpace();
    renderStationList();
    try {
      await browserAction({ action: 'navigate', url: targetUrl });
    } catch (error) {
      console.warn('web tune failed:', error);
    }
    if (pendingStart === start) {
      pendingStart = null;
      renderStationList();
    }
    return;
  }
  const current = getState().currentItem;
  // A Computer stop is playing when the item playing is one of its files.
  if (!restart && (alreadyPlaying(s, getState()) || (getState().isPlaying && s.entries
      && s.entries.some((entry) => computerItemId(entry) === current?.id)))) {
    ignoredId = '';
    ignoredQueue = null;
    followPlayback();
    return;
  }
  const { entries, index, options, message } = s.entries ? computerSelection(s, availableEntry) : {};
  if (message) {
    renderStationList();
    showSelectionMessage(message);
    return;
  }

  const shuffledOwn = !isMixedBands() && isOwnBand(state.band) && state.band === 'music' && getState().settings.tunerShuffle === true;
  const playIndex = entries && shuffledOwn && entries.length > 1 ? Math.floor(Math.random() * entries.length) : index;
  const playOptions = entries
    ? {
      ...options, ...(shuffledOwn ? { shuffle: true } : {}),
      tunerOrigin: { band: isMixedBands() ? ownStopBand(s) : state.band, stopId: s.id },
    }
    : options;
  const itemId = entries ? computerItemId(entries[playIndex]) : s.id;
  const start = pendingStart = { itemId, stopId: s.id };
  ignoredId = itemId === current?.id ? '' : current?.id || '';
  shuffleBag.mark(s.id);
  renderStationList();
  try {
    if (entries) await playComputerEntries(entries, playIndex, playOptions);
    else await playItem(withoutFavoriteName(s));
    if (getState().currentItem?.id === itemId && tunerPlaybackStatus() === 'Loading\u2026') return;
  } catch (error) {
    console.warn('play failed:', error);
  }
  if (pendingStart === start) {
    pendingStart = null;
    renderStationList();
  }
}

/** Starred stations for the current band (and country, when one is chosen),
 *  in the order the Library shows favorites ("My order" or A-Z, from
 *  settings.favoritesSort). With `groupId`, only that category's stations.
 *  Purely local: no source requests. */
export function favoriteStations(favorites, { band, country = '', settings = {}, groupId = '' } = {}) {
  const seen = new Set();
  const groups = groupId ? favoriteGroupsSnapshot() : null;
  const matches = favoritesInDisplayOrder(favorites, settings).filter((item) => (
    item?.id && !isWebBookmarkItem(item) && item.type === band
    && (!country || String(item.country || '').toUpperCase() === country)
    && (!groups || groups.inGroup(item.id, groupId))
    && !seen.has(item.id) && seen.add(item.id)
  ));
  // A renamed favorite is shown on the dial and the cards under its new name.
  const { names } = favoriteNamesSnapshot();
  return filterContentItems(matches, settings).map((item) => withFavoriteName(item, names));
}

/** What the empty list says for the live sources: a source that did not
 *  answer is not "no stations". `retry` tells whether an automatic try is
 *  waiting (`waiting`) and how many were made (`tries`). */
export function emptyLiveText(loading, sourceStates, retry = {}) {
  if (loading) return 'Loading stations\u2026';
  const failed = [...(sourceStates?.values?.() || [])].some((status) => status?.state === 'error');
  if (!failed) return 'No stations found for this country.';
  if (retry.waiting) {
    return 'The stations could not be loaded. Trying again by itself in a few seconds, or press Radio or TV above to try now.';
  }
  if (retry.tries > 0) {
    return 'The stations could not be loaded, also after trying again. Press Radio or TV above to try again.';
  }
  return 'The stations could not be loaded. Press Radio or TV above to try again.';
}

/** What the live list on the dial depends on; a reload with the same key
 *  keeps the list (see refreshKeepsList in lib/live-load.js). */
export function tunerListKey({ band, country = '', sourceFilter = 'all', enabled = '', showExplicit = false } = {}) {
  return [band, country, sourceFilter, enabled, showExplicit ? 'explicit' : 'filtered'].join('|');
}

function currentListKey() {
  return tunerListKey({
    // One band: its id, as it was. A mix: its bands ("radio+music").
    band: state.selectedBands.join('+'), country: state.country, sourceFilter: state.sourceFilter,
    enabled: enabledSignature(), showExplicit: getState().settings.showExplicitContent === true,
  });
}

/** The tooltip also explains where to find favorites saved in the other band. */
export function favoriteStationCaption(count, favorites, { band, groupName, ...filters }) {
  const other = band === 'radio' ? 'tv' : 'radio';
  const otherName = other === 'tv' ? 'TV' : 'Radio';
  const otherCount = favoriteStations(favorites, { ...filters, band: other }).length;
  const noun = band === 'radio' ? 'station' : 'channel';
  const base = `${count} favorite ${noun}${count === 1 ? '' : 's'}${groupName ? ` in ${groupName}` : ''}`;
  if (!otherCount) return { text: base, title: base };
  return {
    text: `${base} \u00b7 ${otherCount} more in ${otherName}`,
    title: `${base} \u00b7 ${otherCount} more saved as ${other === 'tv' ? 'TV' : 'radio'} (switch to ${otherName} to see ${otherCount === 1 ? 'it' : 'them'})`,
  };
}

/** Where the dial lands after its list is rebuilt: on the selected station
 *  when it is still listed, otherwise on the first station. */
export function keptStationIndex(stations, selectedId) {
  const kept = selectedId ? (stations || []).findIndex((item) => item?.id === selectedId) : -1;
  return kept >= 0 ? kept : 0;
}

function loadFavoriteStations() {
  // A mix that is still asking live sources is never cut short from here.
  if (isMixedBands() && !mixedIsLocal()) {
    refreshMixedStops();
    return;
  }
  state.loadGen += 1;
  state.requestAbort?.abort();
  state.requestAbort = null;
  stopLiveGrowth();
  state.loading = false;
  state.sourceStates = new Map();
  state.listKey = '';
  autoRetry.reset();
  sourceRetries.stop();
  const selectedId = state.stations[state.index]?.id || getState().currentItem?.id || '';
  if (isMixedBands()) {
    // A mix with nothing to ask the network for (or only favorites).
    rebuildSourceSelect();
    setStations(collectMixedStops());
  } else if (isFavoritesBand(state.band)) {
    rebuildSourceSelect();
    setStations(mixedFavoriteStops(getState().favorites, {
      settings: getState().settings,
      groupId: favoriteGroupSource(),
      computerItems: getComputerLibrary().items,
    }));
  } else if (isWebBand(state.band)) {
    rebuildSourceSelect();
    setStations(webStopsForFilter(state.sourceFilter));
  } else if (isOwnBand(state.band)) {
    rebuildSourceSelect();
    ownView = ownStopView(state.band, isFavoritesSource(state.sourceFilter), favoriteGroupSource());
    setStations(ownView.stations);
  } else {
    reconcileFavoriteGroupSource();
    setStations(favoriteStations(getState().favorites, {
      band: state.band, country: state.country, settings: getState().settings,
      groupId: favoriteGroupSource(),
    }));
    rebuildSourceSelect();
  }
  // A reorder or a new sort keeps the dial on the same station, and nothing
  // here tunes, so the stream playing now is not restarted.
  state.index = keptStationIndex(state.stations, selectedId);
  showSelection();
  renderStationCaption();
}

async function loadStations({ onlySourceIds = null, preserve = false, automatic = false } = {}) {
  if (isMixedBands()) {
    if (mixedIsLocal()) loadFavoriteStations();
    else await loadMixedStops({ onlySourceIds, preserve, automatic });
    return;
  }
  if (isFavoritesBand(state.band) || isWebBand(state.band) || isOwnBand(state.band) || isFavoritesSource(state.sourceFilter)) {
    loadFavoriteStations();
    return;
  }
  // Any reload the user asks for (band, country, source, opening the Tuner)
  // cancels a waiting automatic try and starts its count again.
  if (!automatic) autoRetry.reset();
  const gen = ++state.loadGen;
  state.requestAbort?.abort();
  state.requestAbort = null;
  stopLiveGrowth();
  state.loading = true;
  const selectedId = state.stations[state.index]?.id || '';
  rebuildSourceSelect();
  const key = currentListKey();
  // The same view asked again keeps its list: each source's stations are
  // replaced when it answers, and a source that fails keeps its earlier ones.
  const refresh = !preserve && refreshKeepsList(state.listKey, key, state.stations);
  state.listKey = key;
  if (!preserve) state.sourceStates = new Map();
  if (!preserve && !refresh) {
    setStations([]);
    state.index = 0;
    state.rotationDeg = 0;
  }
  if (followed) showSelection();
  else if (refresh) {
    showSelection();
  } else {
    showSelection();
    ui.stationName.textContent = 'Loading\u2026';
    ui.stationName.removeAttribute('title');
    ui.fitReadout();
  }
  renderStationList();
  // The sources this load asks, each marked as loading before the status
  // line is drawn: it counts only those, and a kept list is never shown as
  // coming "from 0 sources".
  const candidates = liveSources().filter((source) => (
    (state.sourceFilter === 'all' || source.id === state.sourceFilter)
    && (!onlySourceIds || onlySourceIds.has(source.id))
  ));
  // This load asks its sources itself: their automatic tries end (all of
  // them, unless it only asks some again: see applyContentPreference).
  sourceRetries.stop(preserve ? candidates.map((source) => source.id) : null);
  for (const source of candidates) {
    state.sourceStates.set(source.id, refresh
      ? { state: 'loading', count: state.stations.filter((item) => item.source === source.id).length, refreshing: true }
      : { state: 'loading', count: 0 });
  }
  if (!preserve && !refresh) seedCachedLiveStations(candidates, selectedId);
  renderStationCaption();
  try {
    const opts = { limit: 240, type: state.band };
    if (state.country) opts.country = state.country;
    if (candidates.length === 0) {
      if (!preserve) setStations([]);
      state.loading = false;
      showSelection();
      renderStationCaption();
      return;
    }
    const controller = new AbortController();
    state.requestAbort = controller;
    // An automatic try of one source is a job of its own (`attempt`), never
    // joined to the request that failed.
    const ask = (source, signal, attempt = 0) => catalogScheduler.enqueue({
      sourceId: source.id,
      key: `tuner:${gen}:${state.band}${attempt ? `:retry${attempt}` : ''}`,
      priority: CATALOG_PRIORITY.USER,
      signal,
      task: async ({ signal: taskSignal }) => {
        if (!PAGED_LIVE_SOURCES.has(source.id)) {
          return browseLiveOne(source.id, { ...opts, signal: taskSignal });
        }
        const band = state.band;
        const country = state.country;
        const cached = cachedLiveSourceItems(source.id, { band, country, settings: getState().settings });
        const libProgress = !country ? libraryView.sourceProgress?.get(source.id) : null;
        if (!country && libProgress?.exhausted === true && cached.length > 0) {
          pagedCursors.set(source.id, { cursor: libProgress.cursor ?? null, exhausted: true });
          return cached;
        }
        const startCursor = !country ? (libProgress?.cursor ?? null) : null;
        const page = await browsePageOne(source.id, {
          limit: source.id === 'iptv-org' ? 240 : LIBRARY_PAGE_SIZE,
          country: country || undefined,
          cursor: startCursor,
          signal: taskSignal,
        });
        if (!country) syncPagedItemsToLibrary(source.id, page);
        pagedCursors.set(source.id, { cursor: page.cursor ?? null, exhausted: page.exhausted === true });
        const livePage = (page.items || []).filter((item) => (
          item?.delivery === 'live' && item.type === band
          && (!country || String(item.country || '').toUpperCase() === country)
        ));
        return cached.length ? [...cached, ...livePage] : livePage;
      },
    });
    const onItems = (source, items) => {
      state.sourceStates.set(source.id, { state: 'ready', count: items.length });
      sourceRetries.succeeded(source.id);
      publishStations(source.id, items, selectedId);
      if (PAGED_LIVE_SOURCES.has(source.id) && pagedCursors.get(source.id)?.exhausted !== true) {
        scheduleSourceGrowth(gen, source);
      }
    };
    const onFailed = (source, message, error) => {
      // Its stations from the previous load stay on the dial, and it is
      // asked again by itself while the Tuner stays open.
      state.sourceStates.set(source.id, failedSourceState(state.stations, source.id, message));
      renderStationCaption();
      sourceRetries.fail(source, retrySource, {
        error, declaredMs: catalogScheduler.declaredCooldownRemainingMs(source.id),
      });
    };
    // One source asked again: it arrives on the dial as a late answer does.
    const retrySource = (source, signal, isCurrent, attempt) => runLiveLoad({
      candidates: [source],
      signal,
      ask: (one, oneSignal) => ask(one, oneSignal, attempt),
      isCurrent,
      onItems: (one, items) => {
        onItems(one, items);
        // An empty dial's line no longer blames this source.
        if (state.stations.length === 0) renderStationList();
      },
      onFailed,
      onDone() {},
    });
    // Each source goes on the dial as soon as it answers; a slow or stalled
    // source no longer holds the others back, and a load overtaken by a newer
    // one changes nothing (see lib/live-load.js).
    await runLiveLoad({
      candidates,
      signal: controller.signal,
      ask,
      isCurrent: () => gen === state.loadGen,
      onItems,
      onFailed,
      onDone: finishLoad,
    });
    return;
  } catch (err) {
    if (gen !== state.loadGen) return;
    if (err?.name !== 'AbortError') console.warn('Tuner load failed:', err);
    if (!preserve && !refresh) setStations([]);
  }
  if (gen === state.loadGen) finishLoad();
}

/** The end of a live load that is still the current one. */
function finishLoad() {
  state.requestAbort = null;
  state.loading = false;
  // While the whole dial is tried again, single sources are not.
  if (autoRetry.settle(state.stations.length === 0
    && [...state.sourceStates.values()].some((status) => status.state === 'error'))) sourceRetries.stop();
  showSelection();
  renderStationCaption();
}

/* ---------------------------------------------------------------------------
 * Mixed bands: more than one band chosen on the bar.
 *
 * The dial holds the stops of every chosen band taken in turn (a long Radio
 * list cannot bury Music): Computer lists and Web stops are there at once,
 * the live bands from the library's cache at once and then from each source
 * as it answers (see loadMixedStops). One band chosen is not a mix: it uses
 * loadStations and loadFavoriteStations exactly as before.
 * ------------------------------------------------------------------------- */

/** A mix with no live band, or on the favorites source, needs no network. */
function mixedIsLocal() {
  return isFavoritesSource(state.sourceFilter) || selectedLiveBands().length === 0;
}

/** The key a live source's state and stops are kept under: in a mix a source
 *  can serve two bands (Radio and TV), so the band is part of it. */
function liveStateKey(band, sourceId) {
  return isMixedBands() ? `${band}:${sourceId}` : sourceId;
}

/** The mix's stops: one list per chosen band, taken in turn. */
function collectMixedStops() {
  const favoritesOnly = isFavoritesSource(state.sourceFilter);
  const groupId = favoriteGroupSource();
  const { favorites, settings } = getState();
  return interleaveBandLists(state.selectedBands.map((band) => {
    if (isOwnBand(band)) return ownStopView(band, favoritesOnly, groupId).stations;
    if (isWebBand(band)) return webStopsForFilter(favoritesOnly ? state.sourceFilter : 'all');
    if (favoritesOnly) return favoriteStations(favorites, { band, country: state.country, settings, groupId });
    return liveSources(band).flatMap((source) => mixedLive.get(liveStateKey(band, source.id)) || []);
  }));
}

/** The mix's list built again from what is known, the dial staying on the
 *  same stop and nothing asked of the network or the player. */
function rebuildMixedList(fallbackId = '') {
  const selectedId = state.stations[state.index]?.id || fallbackId;
  setStations(collectMixedStops());
  state.index = keptStationIndex(state.stations, selectedId);
  showSelection();
  renderStationCaption();
}

/** The Computer lists, Web stops or favorites of a mix changed: show them
 *  without disturbing a live load in progress. */
function refreshMixedStops() {
  if (mixedIsLocal()) {
    loadFavoriteStations();
    return;
  }
  rebuildSourceSelect();
  rebuildMixedList();
}

/** The (band, source) pairs a mixed load asks. */
function mixedLiveCandidates(onlySourceIds = null) {
  return selectedLiveBands().flatMap((band) => liveSources(band)
    .filter((source) => !onlySourceIds || onlySourceIds.has(source.id))
    .map((source) => ({ id: liveStateKey(band, source.id), band, sourceId: source.id, source })));
}

/** What one live source gives for one band: the same ways as loadStations
 *  asks it (a paged source starts from the library's cursor). */
async function fetchMixedLiveItems(source, band, country, signal) {
  if (!PAGED_LIVE_SOURCES.has(source.id)) {
    return browseLiveOne(source.id, { limit: 240, type: band, ...(country ? { country } : {}), signal });
  }
  const cached = cachedLiveSourceItems(source.id, { band, country, settings: getState().settings });
  const libProgress = !country ? libraryView.sourceProgress?.get(source.id) : null;
  if (!country && libProgress?.exhausted === true && cached.length > 0) {
    pagedCursors.set(source.id, { cursor: libProgress.cursor ?? null, exhausted: true });
    return cached;
  }
  const page = await browsePageOne(source.id, {
    limit: source.id === 'iptv-org' ? 240 : LIBRARY_PAGE_SIZE,
    country: country || undefined,
    cursor: !country ? (libProgress?.cursor ?? null) : null,
    signal,
  });
  if (!country) syncPagedItemsToLibrary(source.id, page);
  pagedCursors.set(source.id, { cursor: page.cursor ?? null, exhausted: page.exhausted === true });
  const livePage = (page.items || []).filter((item) => (
    item?.delivery === 'live' && item.type === band
    && (!country || String(item.country || '').toUpperCase() === country)
  ));
  return cached.length ? [...cached, ...livePage] : livePage;
}

/** The mix on the dial. Local stops and what the library already holds of the
 *  live bands show at once; each live source's stations join (interleaved
 *  with the rest, the dial staying on the same stop) as it answers, and its
 *  later pages are added to the end (scheduleSourceGrowth). */
async function loadMixedStops({ onlySourceIds = null, preserve = false, automatic = false } = {}) {
  if (!automatic) autoRetry.reset();
  const gen = ++state.loadGen;
  state.requestAbort?.abort();
  state.requestAbort = null;
  stopLiveGrowth();
  state.loading = true;
  const selectedId = state.stations[state.index]?.id || '';
  rebuildSourceSelect();
  const key = currentListKey();
  const refresh = !preserve && refreshKeepsList(state.listKey, key, state.stations);
  state.listKey = key;
  if (!preserve) state.sourceStates = new Map();
  if (!preserve && !refresh) mixedLive.clear();
  const candidates = mixedLiveCandidates(onlySourceIds);
  sourceRetries.stop(preserve ? candidates.map((cand) => cand.id) : null);
  for (const cand of candidates) {
    state.sourceStates.set(cand.id, refresh
      ? { state: 'loading', count: mixedLive.get(cand.id)?.length || 0, refreshing: true }
      : { state: 'loading', count: 0 });
    if (!preserve && !refresh) {
      const cached = cachedLiveSourceItems(cand.sourceId, {
        band: cand.band, country: state.country, settings: getState().settings,
      });
      if (cached.length) {
        mixedLive.set(cand.id, cached);
        state.sourceStates.set(cand.id, { state: 'loading', count: cached.length, refreshing: true });
      }
    }
  }
  setStations(collectMixedStops());
  state.index = keptStationIndex(state.stations, followed?.id || selectedId);
  showSelection();
  renderStationCaption();
  if (candidates.length === 0) {
    finishLoad();
    return;
  }
  try {
    const controller = new AbortController();
    state.requestAbort = controller;
    const country = state.country;
    const ask = (cand, signal, attempt = 0) => catalogScheduler.enqueue({
      sourceId: cand.sourceId,
      key: `tuner:${gen}:${cand.band}${attempt ? `:retry${attempt}` : ''}`,
      priority: CATALOG_PRIORITY.USER,
      signal,
      task: ({ signal: taskSignal }) => fetchMixedLiveItems(cand.source, cand.band, country, taskSignal),
    });
    const onItems = (cand, items) => {
      const stops = (items || []).filter((item) => item?.id && item.type === cand.band);
      mixedLive.set(cand.id, stops);
      state.sourceStates.set(cand.id, { state: 'ready', count: stops.length });
      sourceRetries.succeeded(cand.id);
      rebuildMixedList(selectedId);
      if (PAGED_LIVE_SOURCES.has(cand.sourceId) && pagedCursors.get(cand.sourceId)?.exhausted !== true) {
        scheduleSourceGrowth(gen, cand.source);
      }
    };
    const onFailed = (cand, message, error) => {
      // Its stations from the previous answer stay on the dial, and it is
      // asked again by itself while the Tuner stays open.
      state.sourceStates.set(cand.id, failedSourceState(mixedLive.get(cand.id) || [], cand.sourceId, message));
      renderStationCaption();
      sourceRetries.fail(cand, retrySource, {
        error, declaredMs: catalogScheduler.declaredCooldownRemainingMs(cand.sourceId),
      });
    };
    const retrySource = (cand, signal, isCurrent, attempt) => runLiveLoad({
      candidates: [cand],
      signal,
      ask: (one, oneSignal) => ask(one, oneSignal, attempt),
      isCurrent,
      onItems: (one, items) => {
        onItems(one, items);
        if (state.stations.length === 0) renderStationList();
      },
      onFailed,
      onDone() {},
    });
    await runLiveLoad({
      candidates,
      signal: controller.signal,
      ask,
      isCurrent: () => gen === state.loadGen,
      onItems,
      onFailed,
      onDone: finishLoad,
    });
  } catch (err) {
    if (gen !== state.loadGen) return;
    if (err?.name !== 'AbortError') console.warn('Tuner mix load failed:', err);
    finishLoad();
  }
}

function applyContentPreference(showExplicit) {
  // A policy change owns the active generation. If the initial/all-source
  // load has not settled, restart that generation under the new policy so
  // aborting its shared controller cannot strand unrelated live sources.
  if (state.loading) {
    loadStations();
    return;
  }
  if (showExplicit) {
    loadStations({ onlySourceIds: contentAwareLiveSourceIds(), preserve: true });
    return;
  }
  state.loadGen += 1;
  state.requestAbort?.abort();
  state.requestAbort = null;
  state.loading = false;
  const selectedId = state.stations[state.index]?.id || '';
  setStations(filterContentItems(state.stations, false));
  // The list now matches the new setting, so a later reload keeps it.
  state.listKey = currentListKey();
  const restoredIndex = selectedId
    ? state.stations.findIndex((item) => item.id === selectedId)
    : -1;
  state.index = restoredIndex >= 0
    ? restoredIndex
    : Math.min(state.index, Math.max(0, state.stations.length - 1));
  state.rotationDeg = state.index * 12;
  for (const [sourceId, status] of state.sourceStates) {
    if (status.state === 'ready') {
      state.sourceStates.set(sourceId, {
        ...status,
        count: state.stations.filter((item) => item.source === sourceId).length,
      });
    }
  }
  showSelection();
  renderStationCaption();
}

function setBand(b, { reload = false } = {}) {
  // A click adds a band to the mix or takes it out; Favorites stands alone.
  const next = toggleSelectedBands(state.selectedBands, b, visibleBandIds());
  // Clicking the band that is already alone on the dial changes nothing.
  if (!reload && sameSelectedBands(next, state.selectedBands)) return;
  cardArt.clear();
  shuffleBag.reset();
  applySelectedBands(next);
  // "My favorites" (and its categories) applies to every band; a specific source may not.
  if (!isFavoritesSource(state.sourceFilter)) state.sourceFilter = 'all';
  syncBandButtons();
  changeListByHand();
  ui.layout?.sync();
}

function unlockedComputerItems(settings = getState().settings) {
  return isComputerMediaLocked(settings) ? [] : getComputerLibrary().items;
}

function visibleBandIds() {
  return visibleBands(unlockedComputerItems(), getState().settings, {
    hasWeb: hasWebStops(),
    hasFavorites: hasFavoritesBand(),
  });
}

const BAND_MIX_HINT = 'Click to include or remove from the Tuner mix';

function syncBandButtons() {
  const bands = visibleBandIds();
  let bandChanged = false;
  if ((isWebBand(state.band) && !bands.includes(WEB_BAND))
      || (isFavoritesBand(state.band) && !bands.includes(FAVORITES_BAND))) {
    setSingleBand('radio');
    state.sourceFilter = getState().settings.tunerFavoritesOnly === true ? FAVORITES : 'all';
    bandChanged = true;
  } else if (isMixedBands()) {
    // A band that is no longer on the bar (its tab hidden, its files gone)
    // leaves the mix; what is left of it may be one band.
    const kept = normalizeSelectedBands(state.selectedBands, bands);
    if (!sameSelectedBands(kept, state.selectedBands)) {
      cardArt.clear();
      applySelectedBands(kept);
      bandChanged = true;
    }
  }
  for (const btn of ui.bandSwitch.children) {
    btn.hidden = !bands.includes(btn.dataset.band);
    const active = state.selectedBands.includes(btn.dataset.band);
    // The count a Computer band shows on its own button (renderStationCaption)
    // stays while that band is alone on the dial; otherwise the hint shows.
    if (!active || isMixedBands() || !btn.title) {
      btn.title = btn.dataset.band === FAVORITES_BAND ? 'Show only your favorites' : BAND_MIX_HINT;
    }
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  syncShuffleToggle(getState().settings);
  return bandChanged;
}

// Copy decoded pixels only. Drawing an existing image never resolves a URL.
export function paintTunerPlaceholder(parts, station, currentItem, playerArt, status) {
  parts.placeholderName.textContent = station?.title || '';
  parts.placeholderStatus.textContent = status ?? (currentItem ? 'Loading\u2026' : 'Stopped');
  paintArtwork(parts.placeholderArt, station, decodedTunerArtwork(parts.list, station, playerArt));
}

function decodedTunerArtwork(list, item, playerArt) {
  if (item?.id && playerArt?.dataset.stationId === item.id && playerArt.complete && playerArt.naturalWidth) return playerArt;
  const active = list.querySelector('.is-active');
  return active?.dataset.stopId === item?.id ? active?.querySelector('.pill-art-img') : null;
}

function paintArtwork(canvas, station, img) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (img?.complete && img.naturalWidth && img.naturalHeight) {
    const scale = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } else {
    ctx.fillStyle = getComputedStyle(canvas).color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(artworkInitials(station?.title || ''), canvas.width / 2, canvas.height / 2, canvas.width);
  }
}

function showSelectionMessage(text) {
  if (showComputerPlayMessage(text, { transient: true })) return;
  ui.receiverText.hidden = !text;
  ui.playbackText.textContent = ui.playbackText.title = text;
}

function syncPlaybackLine() {
  const { currentItem } = getState();
  const web = !currentItem && activeBrowserStop() ? getBrowserState() : null;
  const status = web ? (web.muted ? 'Muted' : (web.playing_audio ? 'Playing' : 'Paused')) : tunerPlaybackStatus();
  const song = getNowPlaying();
  const line = receiverLine({
    currentItem, web, selected: state.stations[state.index], status,
    program: currentItem && song?.itemId === currentItem.id ? song.title : '',
    message: getComputerPlayMessage(),
  });
  ui.receiverText.hidden = !(line.stationText || line.detailText);
  ui.receiverStatus.hidden = !line.statusText;
  for (const [part, text] of [[ui.receiverStation, line.stationText],
    [ui.playbackText, line.detailText], [ui.receiverStatus, line.statusText]]) {
    if (part.textContent !== text) part.textContent = part.title = text;
  }
  ui.receiverStatus.classList.toggle('is-playing', status === 'Playing');
}

// Where each id sits on a mixed dial, found once per list: a big mix is asked
// on every redraw, and walking it each time would cost a few milliseconds.
const dialIndexes = new WeakMap();

/** The place of an item on a mixed dial: a stop with that id, or a Computer
 *  stop (album, book, song) holding that file. */
function dialPosition(stations, itemId) {
  let index = dialIndexes.get(stations);
  if (!index) {
    index = new Map();
    stations.forEach((station, position) => {
      if (station?.id != null && !index.has(station.id)) index.set(station.id, position);
      for (const entry of station?.entries || []) {
        const id = computerItemId(entry);
        if (!index.has(id)) index.set(id, position);
      }
    });
    dialIndexes.set(stations, index);
  }
  return index.get(itemId) ?? -1;
}

function stationPosition(item) {
  if (!item) return -1;
  if (isMixedBands()) return dialPosition(state.stations, item.id);
  if (isFavoritesBand(state.band)) {
    return state.stations.findIndex((station) => (
      station.id === item.id
      || (station.entries && station.entries.some((entry) => computerItemId(entry) === item.id))
    ));
  }
  if (playingBand(item) !== state.band) return -1;
  if (isOwnBand(state.band)) return ownView?.positions.get(item.id) ?? -1;
  return state.stations.findIndex(station => station.id === item.id);
}

// A personal stream or a station outside the directory's first page can still be tuned.
function positionInLiveList(index) {
  // Only a live band on the dial (Radio, TV, or either of them in a mix) takes it.
  if (index >= 0 || !followed || !selectedLiveBands().includes(followed.type) || isFavoritesSource(state.sourceFilter)
      || !isContentAllowed(followed, getState().settings)) return index;
  if (state.loading && liveSources(followed.type).some(source => source.id === followed.source)
      && state.sourceStates.get(liveStateKey(followed.type, followed.source))?.state !== 'ready') return -1;
  extraStation = followed;
  setStations([...state.stations, followed]);
  return state.stations.length - 1;
}

function showSelection(position = followed ? positionInLiveList(stationPosition(followed)) : state.index) {
  state.index = position;
  state.rotationDeg = restingRotation(position);
  ui.dialBody.setAttribute('transform', `rotate(${state.rotationDeg} 200 200)`);
  updateFrequencyDisplay();
  renderStationList();
}

function followPlayback({ reload = false } = {}) {
  const { currentItem: item, settings } = getState();
  const bands = visibleBands(getComputerLibrary().items, settings, {
    hasWeb: hasWebStops(),
    hasFavorites: hasFavoritesBand(),
  });
  const band = bands.includes(state.band) ? state.band : 'radio';
  const target = playingBand(item);
  const userChoice = turning || Boolean(ignoredId && ignoredId === item?.id)
    || Boolean(ignoredQueue && ignoredQueue === computerQueueState()?.originalEntries);
  const liveWeb = !item && !userChoice ? activeBrowserStop() : null;
  if (liveWeb && bands.includes(WEB_BAND)) {
    const bUrl = normalizeUrlKey(webItemUrl(liveWeb));
    const onDial = () => state.stations.some((s) => isWebBookmarkItem(s) && normalizeUrlKey(webItemUrl(s)) === bUrl);
    // A mix with Web in it lists the page that is playing among its Web stops.
    if (mixedHasWeb() && !isFavoritesSource(state.sourceFilter) && !onDial()) refreshMixedStops();
    // Favorites, or a mix with Web in it, that lists the page stays as it is.
    const alreadyOnFavsWithIt = (isFavoritesBand(state.band) || mixedHasWeb()) && onDial();
    if (!alreadyOnFavsWithIt && (!isWebBand(state.band) || state.sourceFilter !== 'all')) {
      cardArt.clear();
      setSingleBand(WEB_BAND);
      state.sourceFilter = 'all';
      syncBandButtons();
      ui.layout?.sync();
    }
    if (isWebBand(state.band)) loadFavoriteStations();
    const curIdx = state.stations.findIndex((s) => isWebBookmarkItem(s) && normalizeUrlKey(webItemUrl(s)) === bUrl);
    if (curIdx >= 0) showSelection(curIdx);
    else renderStationList();
    return;
  }
  let index = band === state.band ? stationPosition(item) : -1;
  if (!userChoice && !isMixedBands() && bands.includes(target) && isOwnBand(target)
      && (state.sourceFilter === 'all' || isFavoritesSource(state.sourceFilter))) {
    // The player may have advanced or stars may have changed while this tab was closed.
    index = ownStopView(target, isFavoritesSource(state.sourceFilter), favoriteGroupSource()).positions.get(item.id) ?? -1;
  }
  const activeGroupId = favoriteGroupSource();
  const inActiveGroup = activeGroupId && item && favoriteGroupsSnapshot().inGroup(item.id, activeGroupId);
  // In a mix, what is playing from one of its bands (or already on its dial),
  // or nothing playing, leaves the mix as it is and only marks the place.
  const staysInMix = isMixedBands() && (!item
    || (!userChoice && (state.selectedBands.includes(target) || index >= 0)));
  const decision = staysInMix
    ? { band: state.band, source: state.sourceFilter, country: state.country, index, status: item ? tunerPlaybackStatus() : 'Stopped' }
    : tunerFollow({
      item, status: tunerPlaybackStatus(), band, source: state.sourceFilter, country: state.country, bands,
      index, starred: item && isFavorite(item.id),
      group: inActiveGroup ? activeGroupId : '',
      sources: liveSources(target).map(source => source.id),
      sourceAnswered: band === target && state.sourceStates.get(item?.source)?.state === 'ready'
        && (!state.country || state.country === String(item?.country || '').toUpperCase()),
      userChoice,
    });
  if (!decision) {
    if (!bands.includes(state.band)) {
      chooseManually();
      setSingleBand(band);
      syncBandButtons();
      ui.layout?.sync();
      loadStations();
    } else if (reload) loadStations();
    else renderStationList();
    return;
  }
  if (decision.band !== state.band) cardArt.clear();
  const changed = decision.band !== state.band || decision.source !== state.sourceFilter || decision.country !== state.country;
  const removeExtra = extraStation && extraStation.id !== item?.id && state.stations.includes(extraStation);
  if (removeExtra) {
    const selected = state.stations[state.index]?.id;
    setStations(state.stations.filter(station => station !== extraStation));
    state.index = keptStationIndex(state.stations, selected);
  }
  if (extraStation?.id !== item?.id) extraStation = null;
  followed = item;
  ignoredId = '';
  ignoredQueue = null;
  state.sourceFilter = decision.source;
  state.country = ui.countrySel.value = decision.country;
  // Following to another band leaves a mix: that band alone is on the dial.
  if (decision.band !== state.band) setSingleBand(decision.band);
  syncBandButtons();
  ui.layout?.sync();
  if (changed || reload) loadStations();
  else {
    const count = state.stations.length;
    if (item) showSelection(removeExtra ? positionInLiveList(stationPosition(item)) : positionInLiveList(decision.index));
    else showSelection(Math.max(0, state.index));
    if (removeExtra || state.stations.length !== count) renderStationCaption();
  }
}

function syncPlaceholder() {
  if (ui.placeholder.hidden) return;
  const { currentItem } = getState();
  if (currentItem && !expectsPicture(currentItem)) return;
  const liveWeb = !currentItem ? activeBrowserStop() : null;
  if (liveWeb) return;
  const status = tunerPlaybackStatus();
  paintTunerPlaceholder(ui, currentItem || state.stations[state.index], currentItem,
    document.getElementById('player-art'), status);
}

/** A mix with Web among its bands: web stops sit beside the others. */
function mixedHasWeb() {
  return isMixedBands() && state.selectedBands.includes(WEB_BAND);
}

function syncOpenBrowserButton() {
  if (!ui.openBrowserBtn) return;
  const allowBrowser = isTabShown('browser', getState().settings);
  if (!allowBrowser) {
    ui.openBrowserBtn.hidden = true;
    return;
  }
  const currentStop = state.stations[state.index];
  const bState = getBrowserState();
  const webPlaying = !getState().currentItem && Boolean(bState.url) && (bState.playing_audio === true || isWebBookmarkItem(currentStop));
  const webSelected = (isWebBand(state.band) || isFavoritesBand(state.band) || mixedHasWeb())
    && isWebBookmarkItem(currentStop) && Boolean(webItemUrl(currentStop));
  ui.openBrowserBtn.hidden = !(webPlaying || webSelected);
}

function activeStationIndex() {
  if (queuedStopId && state.stations[state.index]?.id === queuedStopId) return state.index;
  if (isWebBand(state.band) || ((isFavoritesBand(state.band) || mixedHasWeb()) && !getState().currentItem)) {
    if (getState().currentItem) return -1;
    if (pendingStart?.stopId) {
      const idx = state.stations.findIndex((s) => s.id === pendingStart.stopId);
      if (idx >= 0) return idx;
    }
    const bState = getBrowserState();
    const bUrl = bState.url ? normalizeUrlKey(bState.url) : '';
    if (bUrl) {
      const idx = state.stations.findIndex((s) => isWebBookmarkItem(s) && normalizeUrlKey(webItemUrl(s)) === bUrl);
      if (idx >= 0) return idx;
    }
    if (isWebBand(state.band)) return -1;
  }
  return activeTunerStop(state.stations, stationPosition(getState().currentItem), tunerPlaybackStatus(), pendingStart?.stopId);
}

function renderStationList(force = false) {
  if (ui.nextBtn) ui.nextBtn.disabled = state.stations.length === 0;
  if (ui.prevBtn) ui.prevBtn.disabled = state.stations.length === 0;
  syncBrokenNextVisibility();
  syncOpenBrowserButton();
  if (!ui.stationList) return;
  const empty = state.stations.length === 0;
  ui.list.hidden = empty;
  ui.empty.hidden = !empty;
  if (ui.layout?.count(state.stations.length)) return;
  ui.stationList.update(state.stations, state.index, ui.listHeight, state.cardSize, force, ui.columns, activeStationIndex());
  syncPlaybackLine();
  syncPlaceholder();
  if (!empty || !ui.emptyHeight) return;
  let text = emptyLiveText(state.loading, state.sourceStates,
    { waiting: autoRetry.waiting(), tries: autoRetry.tries() });
  const groupId = favoriteGroupSource();
  const groupName = groupId === UNCATEGORIZED ? 'Uncategorized' : favoriteGroupsSnapshot().nameOf(groupId);
  if (isMixedBands()) {
    // On All selected sources the live lines above apply (loading, none found, not loaded).
    if (isFavoritesSource(state.sourceFilter)) {
      text = groupName
        ? `No favorites in ${groupName} in these bands.`
        : 'No favorites in these bands yet. Star stations, local files, or Browser links to add them.';
    } else if (selectedLiveBands().length === 0) {
      text = 'Nothing to play in these bands yet.';
    }
  } else if (isFavoritesBand(state.band)) {
    text = groupName
      ? `No favorites in ${groupName} yet.`
      : 'No favorites yet. Star stations, local files, or Browser links to build your mix.';
  } else if (isWebBand(state.band)) {
    text = groupName
      ? `No saved web links in ${groupName}.`
      : 'No saved web links yet. Open the Browser tab and click \u2606 Favorite, Scan page, or + Add URL to add favorites.';
  } else if (isOwnBand(state.band)) {
    text = groupName ? `No favorites in ${groupName} for this band.` : (state.sourceFilter === FAVORITES ? 'No favorites yet.' : 'No files.');
  } else if (groupName) {
    const what = state.band === 'radio' ? 'radio stations' : 'TV channels';
    text = state.country
      ? `No favorite ${what} in ${groupName} for this country.`
      : `No favorite ${what} in ${groupName}.`;
  } else if (state.sourceFilter === FAVORITES) {
    const what = state.band === 'radio' ? 'radio stations' : 'TV channels';
    text = state.country
      ? `No favorite ${what} for this country.`
      : `No favorite ${what} yet. Choose All live sources, tune around, and star (\u2606) the ones you like.`;
  }
  if (ui.empty.textContent !== text) ui.empty.textContent = text;
}

export function makeStationOption(station, selected) {
  const saved = stopSaved(station);
  const rating = contentBadgeText(station);
  const sourceLine = el('small', { className: 'tuner-station-details' });
  const picture = cardPictures() ? cardArt.box(station) : null;
  const title = station.title || '';
  const pill = el('div', {
    className: 'station-pill' + (selected ? ' is-active' : '') + (saved ? ' is-favorite' : '')
      + (picture ? ' has-art' : ''),
    attrs: { 'data-stop-id': station.id },
  },
  picture,
  el('div', { className: 'tuner-station-text' },
    el('span', { className: 'tuner-station-name', attrs: { title }, text: saved ? `\u2605 ${title}` : title }),
    sourceLine),
  rating ? el('span', { className: 'content-rating-badge', text: rating }) : null);
  if (station.entries) {
    const starList = station.starEntries || station.entries;
    const { button } = computerGroupStar(document, starList, title, !starList.length && station.id ? [station.id] : []);
    button.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
    pill.appendChild(button);
    const available = station.entries.some(availableEntry);
    if (station.type === 'video') {
      const detail = station.detail || getComputerLibrary().folders.find(folder => folder.id === station.entries[0].folder)
        ?.path?.split(/[\\/]/u).filter(Boolean).at(-1);
      sourceLine.textContent = [detail !== title && detail, !available && 'Unavailable'].filter(Boolean).join(' \u00b7 ');
    } else {
      sourceLine.textContent = available ? station.detail || 'Computer' : 'Unavailable';
    }
    // In a mix a Computer card says its kind first, like the live and web cards do.
    if (isMixedBands()) sourceLine.textContent = [ownStopTag(station), sourceLine.textContent].filter(Boolean).join(' \u00b7 ');
    if (!available) pill.setAttribute('aria-disabled', 'true');
    return pill;
  }
  pill.__sourceLine = sourceLine;
  pill.__station = station;
  pill.__saved = saved;
  setPillTrouble(pill);
  return pill;
}

/** A card's "Did not play last time" mark (the user's own stations only),
 *  its tooltip and its accessible text, updated in place. */
function setPillTrouble(pill) {
  const s = pill.__station;
  if (!s) return;
  const trouble = didNotPlayNote(s);
  const source = s.source === 'playlist' ? playlistBadgeName(s) : getSourceLabel(s.source);
  const stream = streamTooltipLine(setPillStream(pill, source));
  pill.classList.toggle('has-trouble', Boolean(trouble));
  pill.setAttribute('title',
    `${pill.__saved ? '\u2605 Favorite \u00b7 ' : ''}${s.title} \u00b7 ${source}${stream ? `\n${stream}` : ''}`
    + `${trouble ? `\n${trouble}` : ''}`);
  let mark = pill.__trouble || null;
  if (!trouble) {
    mark?.remove();
    pill.__trouble = null;
    return;
  }
  if (!mark) {
    // Last, laid over the card's corner: it takes no place in the card's grid.
    mark = el('span', { className: 'pill-trouble', text: '!', attrs: { role: 'img' } });
    pill.appendChild(mark);
    pill.__trouble = mark;
  }
  if (mark.getAttribute('aria-label') !== trouble) mark.setAttribute('aria-label', trouble);
}

/** Update the second line and return the full stream label for the tooltip. */
function setPillStream(pill, source) {
  const station = pill.__station;
  const facts = stationStreamFacts(station);
  const country = String(station.country || '').toUpperCase();
  const radio = station.type === 'radio';
  // Directory facts are already on the item, even before its first play.
  const radioFacts = radio ? {
    codec: facts.codec || station._extra?.codec,
    bitrate: facts.bitrate || station._extra?.bitrate,
  } : null;
  const quality = radio ? compactStreamLabel(radioFacts) : '';
  // Favorites and a mix hold stops of different kinds: each card says which.
  const tagged = isFavoritesBand(state.band) || isMixedBands();
  const typeTag = tagged
    ? (isWebBookmarkItem(station) ? 'Web'
      : station.type === 'radio' ? 'Radio'
        : station.type === 'tv' ? 'TV'
          : station.type === 'audio' ? 'Audio'
            : station.type === 'video' ? 'Video' : '')
    : '';
  const baseText = [source, country, quality].filter(Boolean).join(' \u00b7 ');
  let text = typeTag ? [typeTag, baseText].filter(Boolean).join(' \u00b7 ') : baseText;
  if (isWebBookmarkItem(station)) {
    let webHost = '';
    try { webHost = new URL(webItemUrl(station)).hostname.replace(/^www\./, ''); } catch (_) {}
    if (webHost) {
      text = tagged ? `Web \u00b7 ${webHost}` : `${source} \u00b7 ${webHost}`;
    }
  }
  if (pill.__sourceLine && pill.__sourceLine.textContent !== text) pill.__sourceLine.textContent = text;
  return formatStreamQuality(radio ? { ...facts, ...radioFacts } : facts);
}

export function bindTunerPlaylistNames(content) {
  loadPlaylistBadgeNames(getState().favorites);
  return subscribe('playlists-change', () => {
    for (const pill of content.children) {
      if (pill.__station?.source === 'playlist') setPillTrouble(pill);
    }
  });
}

/** A mark or a stream label changes in place without moving the list. */
export function syncTunerMarks(content = ui.listContent) {
  for (const pill of Array.from(content?.children || [])) setPillTrouble(pill);
}

/** Show the card size chosen in Settings, at once. */
function applyCardSize(size) {
  const next = normalizeTunerCardSize(size);
  if (next === state.cardSize) return;
  state.cardSize = next;
  ui.cardSizeSelect.value = next;
  ui.root?.setAttribute('data-card-size', next);
  if (!cardPictures()) cardArt.clear();
}

/** The band the Tuner is on ('radio' or 'tv'); used for dropped playlists. */
export function tunerBand() { return !isMixedBands() && isLiveBand(state.band) ? state.band : ''; }
// main.js asks through lib/tuner-band.js, so it need not load this module to know the band.
setTunerBandReader(tunerBand);

export function bindTunerLayout(host, stage, onLayout, band = () => state.band) {
  const app = host.parentElement;
  let settings = getState().settings;
  let lastInputs;
  let count = state.stations.length;
  const video = document.getElementById('video-el');
  const events = new AbortController();
  for (const name of ['loadeddata', 'resize', 'emptied', 'playing']) {
    video.addEventListener(name, sync, { signal: events.signal });
  }
  const dockProperties = ['left', 'bottom', 'width', 'height'].map(key => '--tuner-picture-' + key);

  function sync() {
    const { width, height } = stage.getBoundingClientRect();
    const item = getState().currentItem;
    const audioOnly = Boolean(item && !expectsPicture(item)) || Boolean(!item && activeBrowserStop());
    const dockLeaving = Boolean(document.getElementById('video-dock')?.classList.contains('is-leaving'));
    const hasVideo = app.classList.contains('has-video')
      && (app.classList.contains('is-mpv') || app.classList.contains('video-switching') || dockLeaving || (hasPicture(video) && video.readyState >= 2));
    const inputs = {
      width, height, count, band: band(), cardSize: settings.tunerCardSize, stations: settings.tunerStations !== false,
      tone: settings.tunerToneKnobs === true, large: app.classList.contains('video-large'),
      reserved: (!audioOnly && (app.classList.contains('tuner-video-reserved') || app.classList.contains('has-video')))
        || hasVideo,
      hasVideo,
    };
    if (lastInputs && Object.keys(inputs).every(key => inputs[key] === lastInputs[key])) return;
    lastInputs = inputs;
    // The list, two caption lines and three knobs share a fixed stage budget.
    // Toggling their visibility leaves the dial and picture in place.
    const result = tunerStageLayout({ ...inputs, stations: true, tone: true, keepPictureColumn: true, captionWidth: Infinity });
    if (!inputs.stations) Object.assign(result, { list: null, empty: null, caption: null });
    if (!inputs.tone) result.knobs = [];
    const p = result.picture;
    if (p) {
      const values = [p.x, height - p.y - p.height, p.width, p.height];
      dockProperties.forEach((property, i) => app.style.setProperty(property, values[i] + 'px'));
    } else {
      for (const property of dockProperties) app.style.removeProperty(property);
    }
    onLayout(result);
  }

  const observer = new ResizeObserver(sync);
  observer.observe(stage, { box: 'border-box' });
  const changes = new MutationObserver(sync);
  changes.observe(app, { attributes: true, attributeFilter: ['class'] });
  sync();
  return {
    sync,
    count(next) {
      if (count === next) return false;
      count = next;
      sync();
      return true;
    },
    settings(next) {
      const changed = next.tunerStations !== settings.tunerStations || next.tunerToneKnobs !== settings.tunerToneKnobs
        || next.tunerCardSize !== settings.tunerCardSize;
      settings = next;
      if (changed) sync();
    },
    destroy() {
      events.abort();
      changes.disconnect();
      observer.disconnect();
      for (const property of dockProperties) app.style.removeProperty(property);
    },
  };
}

export function applyTunerLayout(parts, { band, dial, list, empty, columns, picture, placeholder, rowHeight, caption, knobs, labelFont }) {
  parts.stage.style.setProperty('--station-row-height', rowHeight + 'px');
  parts.columns = columns;
  parts.stage.dataset.band = band;
  parts.pictureSlot.hidden = !picture;
  if (picture) placeTunerPart(parts.pictureSlot, picture);
  parts.placeholder.hidden = !placeholder;
  placeTunerPart(parts.dialWrap, dial);
  parts.fitReadout?.();
  if (!list && parts.listColumn.contains(document.activeElement)) focusViewControl(parts, parts.stationsToggle);
  parts.listColumn.hidden = !list;
  if (list) {
    // The panel sits in normal flow. Its absolute children still use stage coordinates.
    Object.assign(parts.listColumn.style, {
      marginLeft: list.x + 'px', marginTop: list.y + 'px', width: list.width + 'px',
      height: caption.y + caption.height - list.y + 'px',
    });
    placeTunerPart(parts.list, list);
    placeTunerPart(parts.empty, empty || list);
    placeTunerPart(parts.status, caption);
  }
  parts.listHeight = list?.height || 0;
  parts.emptyHeight = empty?.height || 0;
  if (knobs.length) {
    parts.stage.style.setProperty('--tone-label-font', labelFont + 'px');
    parts.stage.style.setProperty('--tone-glow-scale', knobs[0].knob.width / dial.width);
  } else if (parts.tone?.column.contains(document.activeElement)) focusViewControl(parts, parts.toneToggle);
  parts.tone?.setLayout(knobs);
}

function focusViewControl(parts, toggle) {
  let open = false;
  try { open = Boolean(toggle?.closest?.(':popover-open')); } catch (_) { open = false; }
  const button = open ? toggle : parts.viewButton;
  button?.focus?.();
}

// Audiobooks alone on the dial always play in order, so Shuffle is off and
// locked there; the saved setting comes back with any other band.
function syncShuffleToggle(settings) {
  const shuffled = tunerShuffleActive(settings);
  if (ui.shuffleToggle) {
    const locked = isAudiobooksOnly(state.selectedBands);
    ui.shuffleToggle.disabled = locked;
    ui.shuffleToggle.setAttribute('aria-pressed', String(shuffled));
    ui.shuffleToggle.title = locked ? 'Audiobooks always play in order'
      : shuffled ? 'Shuffle: On (click to turn off)' : 'Shuffle stations and stops';
  }
  if (ui.nextBtn) {
    const scopeHint = isAlbumOnlyScope() ? ' in this album' : '';
    ui.nextBtn.title = shuffled
      ? `Play next (shuffled${scopeHint})`
      : `Play next${scopeHint || ' station or stop'}`;
  }
}

function syncTunerToggles(settings) {
  ui.stationsToggle.setAttribute('aria-pressed', String(settings.tunerStations !== false));
  const shown = settings.tunerToneKnobs === true;
  ui.toneToggle.setAttribute('aria-pressed', String(shown));
  syncShuffleToggle(settings);
  if (shown) ui.tone ||= mountToneKnobs(ui.stage);
  else if (ui.tone) {
    if (ui.tone.column.contains(document.activeElement)) focusViewControl(ui, ui.toneToggle);
    ui.tone.destroy();
    ui.tone = null;
  }
}

const subs = [];
function tearDown() {
  followed = null;
  ignoredId = '';
  ignoredQueue = null;
  turning = false;
  queuedStopId = '';
  pendingStart = null;
  dialSettle.cancel();
  favoriteViews.clear();
  state.loadGen += 1;
  state.requestAbort?.abort();
  state.requestAbort = null;
  stopLiveGrowth();
  state.loading = false;
  autoRetry.stop();
  sourceRetries.stop();
  cardArt.clear();
  ui.tone?.destroy();
  ui.tone = null;
  ui.stationList?.destroy();
  ui.stationList = null;
  ui.layout = null;
  while (subs.length) { try { subs.pop()(); } catch (_) {} }
  if (ui.unbindDial) { try { ui.unbindDial(); } catch (_) {} ui.unbindDial = null; }
}

export function renderTuner(host) {
  tearDown();
  // The saved preference seeds the first visit. Later visits keep the current
  // source, including a source chosen to follow playback.
  if (!ui.root && getState().settings.tunerFavoritesOnly === true) state.sourceFilter = FAVORITES;
  state.cardSize = normalizeTunerCardSize(getState().settings.tunerCardSize);
  let snapshot = getComputerLibrary();
  // Swapping Music for Movies changes the dial even if both layouts have local media.
  const localBands = settings => ownBands.filter(({ id }) => hasLocalMediaTab(settings, id));
  let computerShown = localBands(getState().settings);
  let browserShown = getState().settings.tabsShown?.browser !== false;
  const readFolders = () => {
    offlineFolders = new Set(snapshot.folders.filter(folder => folder.available === false).map(folder => folder.id));
  };
  readFolders();
  const root = buildShell();
  host.appendChild(root);
  // The dimmed Visualizer behind it, while its setting asks for it.
  subs.push(attachTunerBackground(root));
  state.enabledSignature = enabledSignature();
  state.contentPreference = getState().settings.showExplicitContent === true;
  state.favoritesSort = normalizeFavoritesSort(getState().settings.favoritesSort);
  state.videoTitles = videoTitleSource(getState().settings);
  syncTunerToggles(getState().settings);
  const layout = bindTunerLayout(host, ui.stage, (result) => {
    applyTunerLayout(ui, result);
    renderStationList(true);
  });
  ui.layout = layout;
  subs.push(layout.destroy);
  const artEvents = new AbortController();
  for (const target of [ui.list, document.getElementById('player-art')]) {
    target.addEventListener('load', () => { syncPlaceholder(); }, { capture: true, signal: artEvents.signal });
  }
  subs.push(() => artEvents.abort(), subscribe('current-item', (item) => {
    if (!item) chooseManually();
    else if (pendingStart && pendingStart.itemId !== item.id) pendingStart = null;
    followPlayback();
    ui.layout?.sync();
  }), subscribe('computer-queue-ended', advanceEndedQueue), subscribe('tuner-playback-status', (status) => {
    if (status !== 'Loading\u2026' && pendingStart?.itemId === getState().currentItem?.id) pendingStart = null;
    renderStationList();
  }), subscribe(NOW_PLAYING_EVENT, syncPlaybackLine), subscribe('computer-track-message', syncPlaybackLine));
  subs.push(subscribe(COMPUTER_LOCK_EVENT, () => {
    syncBandButtons();
    refreshList();
  }));
  subs.push(subscribeComputerLibrary(next => {
    const itemsChanged = snapshot.items !== next.items;
    const artChanged = snapshot.artGeneration !== next.artGeneration;
    const availabilityChanged = snapshot.folders !== next.folders || snapshot.missingFiles !== next.missingFiles;
    const foldersChanged = snapshot.folders !== next.folders;
    snapshot = next;
    if (!computerShown.length) return;
    if (foldersChanged) readFolders();
    if (itemsChanged || artChanged) {
      const wasMixed = isMixedBands();
      const bandChanged = syncBandButtons();
      const target = playingBand(followed);
      if (wasMixed) {
        // A mix takes the new Computer lists in place; a band that left it
        // (its files are gone) is loaded again.
        cardArt.clear();
        if (bandChanged) loadStations();
        else if (state.selectedBands.some(isOwnBand)) refreshMixedStops();
      } else if (isFavoritesBand(state.band)) {
        cardArt.clear();
        loadFavoriteStations();
      } else if (isOwnBand(state.band) || (isOwnBand(target) && visibleBands(next.items, getState().settings).includes(target))) {
        cardArt.clear();
        followPlayback({ reload: true });
      }
    } else if (availabilityChanged && (state.selectedBands.some(isOwnBand) || isFavoritesBand(state.band))) renderStationList(true);
  }));
  subs.push(subscribe(BROWSER_BAR_CHANGE, () => {
    if (getState().mode !== 'tuner') return;
    const wasMixed = isMixedBands();
    const bandChanged = syncBandButtons();
    if (wasMixed && bandChanged) {
      // Web left the mix (nothing saved there any more).
      ui.layout?.sync();
      loadStations();
    } else if (!getState().currentItem && activeBrowserStop()) {
      followPlayback();
    } else if (isWebBand(state.band)) {
      loadFavoriteStations();
    } else {
      syncOpenBrowserButton();
    }
  }));
  subs.push(subscribeBrowserState((next, prev) => {
    if (getState().mode !== 'tuner') return;
    const changed = next.url !== prev?.url
      || next.playing_audio !== prev?.playing_audio
      || next.muted !== prev?.muted
      || next.title !== prev?.title
      || next.media_title !== prev?.media_title
      || next.artwork !== prev?.artwork;
    if (!changed) return;
    syncPlaybackLine();
    if (isWebBand(state.band)) {
      const liveKey = activeBrowserStop() ? normalizeUrlKey(next.url) : '';
      loadFavoriteStations();
      if (liveKey && !turning) {
        const curIdx = state.stations.findIndex((s) => isWebBookmarkItem(s) && normalizeUrlKey(webItemUrl(s)) === liveKey);
        if (curIdx >= 0) showSelection(curIdx);
      }
    } else if (!getState().currentItem && next.playing_audio && !prev?.playing_audio) {
      followPlayback();
    } else if (isFavoritesBand(state.band) || mixedHasWeb()) {
      renderStationList();
    } else {
      syncOpenBrowserButton();
    }
  }));
  void fetchBrowserBookmarks().then((list) => {
    if (getState().mode !== 'tuner') return;
    webBookmarks = Array.isArray(list) ? list : [];
    syncBandButtons();
    if (isWebBand(state.band)) loadFavoriteStations();
    else if (mixedHasWeb()) refreshMixedStops();
  }).catch(() => {});
  followPlayback({ reload: true });
  root.focus();
  subs.push(subscribe('settings-change', (settings) => {
    if (getState().mode !== 'tuner') return;
    syncVizLevel(settings);
    syncTunerToggles(settings);
    applyCardSize(settings.tunerCardSize);
    layout.settings(settings);
    const nextSignature = enabledSignature(settings);
    const nextPreference = settings.showExplicitContent === true;
    const sourcesChanged = nextSignature !== state.enabledSignature;
    const contentChanged = nextPreference !== state.contentPreference;
    const nextSort = normalizeFavoritesSort(settings.favoritesSort);
    const sortChanged = nextSort !== state.favoritesSort;
    const nextVideoTitles = videoTitleSource(settings);
    const videoTitlesChanged = nextVideoTitles !== state.videoTitles;
    state.enabledSignature = nextSignature;
    state.contentPreference = nextPreference;
    state.favoritesSort = nextSort;
    state.videoTitles = nextVideoTitles;
    if (videoTitlesChanged) favoriteViews.clear();
    const nextShown = localBands(settings);
    const computerTabChanged = !sameSelectedBands(nextShown, computerShown);
    const wasMixed = isMixedBands();
    let bandsMoved = false;
    if (computerTabChanged) {
      computerShown = nextShown;
      readFolders();
      bandsMoved = syncBandButtons();
      if (!wasMixed && (isOwnBand(state.band) || followed?.source === 'computer')) {
        chooseManually();
        ignoredId = '';
        ignoredQueue = null;
        followPlayback({ reload: true });
        return;
      }
    }
    const nextBrowserShown = settings.tabsShown?.browser !== false;
    const browserTabChanged = nextBrowserShown !== browserShown;
    if (browserTabChanged) browserShown = nextBrowserShown;
    if (wasMixed) {
      // A hidden tab takes its band out of the mix; what is left of it may be one band.
      bandsMoved = syncBandButtons() || bandsMoved;
      if (bandsMoved) {
        ui.layout?.sync();
        cardArt.clear();
        loadStations();
      } else if (sourcesChanged || contentChanged) loadStations();
      else if (sortChanged || videoTitlesChanged || computerTabChanged || browserTabChanged) refreshMixedStops();
      else syncOpenBrowserButton();
      return;
    }
    if (isFavoritesBand(state.band)) {
      syncBandButtons();
      if (sortChanged || videoTitlesChanged || contentChanged || computerTabChanged || browserTabChanged) loadFavoriteStations();
      else syncOpenBrowserButton();
      return;
    }
    if (isWebBand(state.band)) {
      syncBandButtons();
      if (settings.tabsShown?.browser === false) { setBand('radio', { reload: true }); return; }
      if (sortChanged || contentChanged) loadFavoriteStations();
      return;
    }
    if (isOwnBand(state.band)) {
      if (videoTitlesChanged && state.band === 'videos') loadFavoriteStations();
      return;
    }
    if (isFavoritesSource(state.sourceFilter)) {
      if (sourcesChanged || contentChanged || sortChanged) loadFavoriteStations();
    } else if (sourcesChanged) loadStations();
    else if (contentChanged) applyContentPreference(nextPreference);
  }));
  subs.push(subscribe('favorites-change', () => {
    if (getState().mode !== 'tuner') return;
    loadPlaylistBadgeNames(getState().favorites);
    favoriteViews.clear();
    const bandChanged = syncBandButtons();
    if (bandChanged) {
      ui.layout?.sync();
      loadStations();
    } else if (isMixedBands()) refreshMixedStops();
    else if (isFavoritesBand(state.band) || isWebBand(state.band) || isFavoritesSource(state.sourceFilter)) loadFavoriteStations();
    else { rebuildSourceSelect(); updateFrequencyDisplay(); renderStationList(true); }
    if (followed && state.index < 0) followPlayback();
  }));
  subs.push(subscribe(FAVORITE_GROUPS_EVENT, () => {
    if (getState().mode !== 'tuner') return;
    favoriteViews.clear();
    if (isMixedBands()) refreshMixedStops();
    else if (isFavoritesBand(state.band) || isWebBand(state.band) || isFavoritesSource(state.sourceFilter)) loadFavoriteStations();
    else rebuildSourceSelect();
    if (followed && state.index < 0) followPlayback();
  }));
  // A new or removed picture in the station-images folder (Refresh).
  subs.push(onStationImagesChange(() => {
    if (getState().mode === 'tuner' && cardPictures() && cardArt.stationImagesChanged()) renderStationList(true);
  }));
  // A station's "Did not play last time" mark came or went.
  subs.push(onDidNotPlayChange(() => {
    if (getState().mode === 'tuner') syncTunerMarks();
  }));
  // A station played with a new format or bitrate.
  subs.push(onPlayedStreamChange(() => {
    if (getState().mode === 'tuner') syncTunerMarks();
  }));
  subs.push(registerBrokenNextProvider(() => (
    getState().mode === 'tuner' && !isAlbumOnlyScope() && dialCanTurn(state.stations.length)
  )));
  subs.push(subscribe('player-broken-next', () => {
    if (getState().mode === 'tuner') advanceNext({ automatic: true });
  }));
  subs.push(subscribe('mode-change', (mode) => {
    if (mode !== 'tuner') tearDown();
  }));
}
