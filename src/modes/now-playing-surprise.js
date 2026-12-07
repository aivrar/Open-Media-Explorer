import { randomOne } from '../lib/search.js';
import { playlistBadgeName } from '../lib/playlists.js';
import { SOURCES, getSourceLabel } from '../lib/sources.js';
import {
  getPlaybackActionCount, playItem, registerBrokenNextProvider, syncBrokenNextVisibility,
} from '../lib/player.js';
import { catalogScheduler, CATALOG_PRIORITY } from '../lib/catalog-scheduler.js';
import { isContentAllowed } from '../lib/content-rating.js';
import { didNotPlayNote } from '../lib/did-not-play-view.js';
import { AUTO_NEXT_OPTIONS, createAutoAdvanceTimer, createShuffleBag, formatCountdown } from '../lib/auto-advance.js';

const TYPES = [
  ['radio', 'Radio'], ['tv', 'TV'],
  ['video', 'Video'], ['audio', 'Audio'],
];
const ALL_TYPE_IDS = TYPES.map(([type]) => type);
const filter = { types: new Set(ALL_TYPE_IDS), country: '', tag: '', source: 'all' };
const timerState = { seconds: 0 };
const SURPRISE_DEADLINE_MS = 20_000;
const SOURCE_DEADLINE_MS = 4_000;
const CONNECT_TIMEOUT_MS = 6_000;
const AUTO_SKIP_DELAY_MS = 120;
const MAX_AUTO_SKIPS = 8;
let nextRequest = 0;
let lastPick = null;
let lastSource = '';
const failedIds = new Set();
const favoritesBag = createShuffleBag();

export function enabledSurpriseSources(settings) {
  return SOURCES.filter(({ id }) => settings.enabledSources?.[id] !== false);
}

export function mountSurprise(host, {
  doc, subscribe, getMode, getSettings, getCurrentItem,
  isPlaying = () => false,
  getFavorites = () => [],
  random = randomOne, play = playItem,
  playbackActionCount = getPlaybackActionCount,
  randomNumber = Math.random,
  setIntervalTimer = (fn, ms) => globalThis.setInterval(fn, ms),
  clearIntervalTimer = (id) => globalThis.clearInterval(id),
  setTimeoutTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeoutTimer = (id) => globalThis.clearTimeout(id),
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
}) {
  let destroyed = false;
  let activeRequest = null;
  const isLoading = () => activeRequest !== null;
  let cancelRequest = null;
  let connectTimer = null;
  let skipTimer = null;
  let consecutiveSkips = 0;

  function control(tag, className, attrs, text = '', parent = host) {
    const node = doc.createElement(tag);
    node.className = className;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  const typeGroup = control('div', 'np-surprise-group np-surprise-types', { role: 'group', 'aria-label': 'Media types' });
  const chips = TYPES.map(([type, label]) => {
    const chip = control('button', 'chip', { type: 'button', title: `Include ${label} (select any combination)` }, label, typeGroup);
    chip.addEventListener('click', () => {
      if (filter.types.has(type)) filter.types.delete(type);
      else filter.types.add(type);
      consecutiveSkips = 0;
      syncChips();
    });
    return [type, chip];
  });
  function syncChips() {
    for (const [type, chip] of chips) {
      const active = !chip.disabled && filter.types.has(type);
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
  }
  syncChips();

  const filterGroup = control('div', 'np-surprise-group np-surprise-filters', { role: 'group', 'aria-label': 'Discovery filters' });
  const country = control('input', 'chip np-surprise-field', {
    type: 'text', placeholder: 'Country (US)', maxlength: '2', 'aria-label': 'Country',
  }, '', filterGroup);
  country.value = filter.country;
  country.addEventListener('input', () => {
    filter.country = country.value.trim().toUpperCase();
    consecutiveSkips = 0;
  });
  const tag = control('input', 'chip np-surprise-field np-surprise-tag', {
    type: 'text', placeholder: 'Tag (jazz)', 'aria-label': 'Tagged',
  }, '', filterGroup);
  tag.value = filter.tag;
  tag.addEventListener('input', () => {
    filter.tag = tag.value.trim().toLowerCase();
    consecutiveSkips = 0;
  });
  const sourceSelect = control('select', 'chip np-surprise-source', { 'aria-label': 'Surprise source' }, '', filterGroup);
  sourceSelect.addEventListener('change', () => {
    filter.source = sourceSelect.value;
    consecutiveSkips = 0;
    syncTypes();
  });

  const timingGroup = control('div', 'np-surprise-group np-surprise-timing', { role: 'group', 'aria-label': 'Auto-next timer' });
  const timerLabel = control('span', 'np-surprise-timer-label', { 'aria-hidden': 'true' }, 'Play for:', timingGroup);
  const timerSelect = control('select', 'chip np-surprise-timer', {
    'aria-label': 'Time to play before going to next',
  }, '', timingGroup);
  for (const [secs, label] of AUTO_NEXT_OPTIONS) {
    const option = doc.createElement('option');
    option.value = String(secs);
    option.textContent = secs === 0 ? 'Manual' : label;
    timerSelect.appendChild(option);
  }
  const nextBtn = control('button', 'btn np-surprise-next', {
    type: 'button', title: 'Discover and play next channel now', 'aria-label': 'Next channel',
  }, 'Next', timingGroup);
  const countdown = control('span', 'np-surprise-countdown', { 'aria-live': 'off' }, '', timingGroup);
  countdown.hidden = true;

  const status = control('div', 'np-surprise-status', { role: 'status' });

  function isSwitchOn() {
    return getSettings().nowPlayingSurprise === true;
  }

  function isActive() {
    return !destroyed && getMode() === 'now-playing' && isSwitchOn();
  }

  function clearWatchdogs() {
    if (connectTimer !== null) {
      clearTimeoutTimer(connectTimer);
      connectTimer = null;
    }
    if (skipTimer !== null) {
      clearTimeoutTimer(skipTimer);
      skipTimer = null;
    }
  }

  function rememberFailed(itemId) {
    if (!itemId) return;
    failedIds.add(itemId);
    if (failedIds.size > 200) {
      failedIds.delete(failedIds.values().next().value);
    }
  }

  function skipUnavailable(reason, failedId) {
    if (!isActive() || isLoading()) return;
    clearWatchdogs();
    rememberFailed(failedId);
    if (consecutiveSkips >= MAX_AUTO_SKIPS) {
      status.textContent = 'Could not find a working stream \u2014 try again or adjust filters.';
      return;
    }
    consecutiveSkips += 1;
    status.textContent = reason;
    skipTimer = setTimeoutTimer(() => {
      skipTimer = null;
      if (isActive() && !isLoading()) surprise({ autoSkip: true });
    }, AUTO_SKIP_DELAY_MS);
  }

  function armConnectWatchdog(pick) {
    clearWatchdogs();
    if (!pick || !isActive() || connectTimeoutMs <= 0) return;
    const expectedId = pick.id;
    connectTimer = setTimeoutTimer(() => {
      connectTimer = null;
      if (!isActive() || isLoading()) return;
      if (lastPick?.id !== expectedId) return;
      if (getCurrentItem()?.id === expectedId && isPlaying()) return;
      skipUnavailable('Slow or unavailable \u2014 trying next\u2026', expectedId);
    }, connectTimeoutMs);
  }

  const autoTimer = createAutoAdvanceTimer({
    onTrigger: () => {
      if (isActive() && timerState.seconds > 0 && !isLoading()) {
        consecutiveSkips = 0;
        surprise();
      }
    },
    onTick: (remaining, total) => {
      const show = isSwitchOn() && total > 0 && remaining > 0;
      countdown.hidden = !show;
      countdown.textContent = show ? `Next in ${formatCountdown(remaining)}` : '';
    },
    setTimer: setIntervalTimer,
    clearTimer: clearIntervalTimer,
  });

  function syncTimingUi() {
    const on = isSwitchOn();
    timerSelect.value = String(timerState.seconds);
    nextBtn.hidden = !on;
    nextBtn.disabled = isLoading() || !on;
    timerLabel.classList.toggle('is-dim', !on);
  }

  function syncAutoTimer() {
    const activePlay = isActive() && timerState.seconds > 0 && !isLoading()
      && Boolean(getCurrentItem()) && Boolean(isPlaying());
    if (activePlay && lastPick && getCurrentItem()?.id === lastPick.id) {
      clearWatchdogs();
      consecutiveSkips = 0;
    }
    autoTimer.setRunning(activePlay);
  }

  timerSelect.addEventListener('change', () => {
    const nextSeconds = Number(timerSelect.value) || 0;
    timerState.seconds = nextSeconds;
    autoTimer.setIntervalSeconds(isSwitchOn() ? nextSeconds : 0);
    syncTimingUi();
    syncAutoTimer();
  });

  function canPlay(item) {
    const settings = getSettings();
    if (item.source === 'playlist' || item.source === 'computer') return isContentAllowed(item, settings);
    return settings.enabledSources?.[item.source] !== false && isContentAllowed(item, settings);
  }

  function syncTypes() {
    const isFav = filter.source === 'favorites';
    const sources = enabledSurpriseSources(getSettings()).filter(({ id }) => filter.source === 'all' || id === filter.source);
    for (const [type, chip] of chips) {
      chip.disabled = !isFav && !sources.some(({ types }) => types.includes(type));
    }
    syncChips();
  }

  function syncSettings() {
    const enabled = enabledSurpriseSources(getSettings());
    const hasFavs = (getFavorites() || []).length > 0;
    if (filter.source === 'favorites' && !hasFavs) filter.source = 'all';
    if (filter.source !== 'all' && filter.source !== 'favorites' && !enabled.some(({ id }) => id === filter.source)) {
      filter.source = 'all';
    }
    sourceSelect.replaceChildren();
    const entries = [
      ['all', 'Any source'],
      ...(hasFavs ? [['favorites', '\u2605 My favorites']] : []),
      ...enabled.map(({ id, displayName }) => [id, displayName]),
    ];
    for (const [value, label] of entries) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      sourceSelect.appendChild(option);
    }
    sourceSelect.value = filter.source;
    syncTypes();
    if (!isSwitchOn()) {
      activeRequest = null;
      cancelRequest?.();
      cancelRequest = null;
      clearWatchdogs();
      lastPick = null;
      consecutiveSkips = 0;
      autoTimer.setIntervalSeconds(0);
      status.textContent = '';
    } else {
      autoTimer.setIntervalSeconds(timerState.seconds);
      if (lastPick && !canPlay(lastPick)) {
        lastPick = null;
        clearWatchdogs();
        if (!isLoading()) syncPick();
      }
    }
    syncTimingUi();
    syncAutoTimer();
    syncBrokenNextVisibility();
  }

  function selectionText(item) {
    const source = item.source === 'playlist' ? playlistBadgeName(item)
      : filter.source === 'favorites' ? 'My favorites' : getSourceLabel(item.source);
    return `Selected from ${source}.`;
  }

  function syncPick() {
    const current = getCurrentItem();
    const picked = isSwitchOn() && lastPick && current?.id === lastPick.id && current.source === lastPick.source;
    if (!picked) lastPick = null;
    status.textContent = picked ? selectionText(lastPick) : '';
    syncBrokenNextVisibility();
  }

  function activeFilterTypes() {
    const selected = new Set();
    for (const [type, chip] of chips) {
      if (!chip.disabled && filter.types.has(type)) selected.add(type);
    }
    return selected;
  }

  async function surprise({ autoSkip = false } = {}) {
    if (isLoading() || !isActive()) return;
    if (!autoSkip) consecutiveSkips = 0;
    clearWatchdogs();
    const requestGen = ++nextRequest;
    const actionCount = playbackActionCount();
    activeRequest = requestGen;
    syncTimingUi();

    try {
      const enabled = enabledSurpriseSources(getSettings());
      const filterTypes = activeFilterTypes();
      const filterCountry = filter.country;
      const filterTag = filter.tag;
      const currentId = getCurrentItem()?.id || '';
      const passesBase = (i) => {
        if (filterTypes.size && !filterTypes.has(i.type)) return false;
        if (filterCountry && (!i.country || i.country.toUpperCase() !== filterCountry)) return false;
        if (filterTag && !(i.tags || []).some((t) => String(t).toLowerCase().includes(filterTag))) return false;
        return canPlay(i);
      };
      const passesHealthy = (i) => passesBase(i) && !failedIds.has(i.id) && !didNotPlayNote(i);

      if (filter.source === 'favorites') {
        const healthyFavs = (getFavorites() || []).filter(passesHealthy);
        const favPool = healthyFavs.length ? healthyFavs : (getFavorites() || []).filter(passesBase);
        const curIdx = favPool.findIndex((i) => i.id === currentId);
        const chosenIdx = favoritesBag.pickIndex(favPool, curIdx);
        const chosen = chosenIdx >= 0 ? favPool[chosenIdx] : null;
        if (!isActive()) return;
        if (chosen && canPlay(chosen)) {
          lastPick = { ...chosen };
          lastSource = chosen.source;
          status.textContent = selectionText(chosen);
          armConnectWatchdog(lastPick);
          play(lastPick).catch(() => {});
        } else {
          status.textContent = 'No matching favorite found.';
        }
        return;
      }

      let candidatePool = enabled;
      if (filter.source !== 'all') {
        candidatePool = candidatePool.filter((source) => source.id === filter.source);
      }
      if (filterTypes.size) {
        candidatePool = candidatePool.filter((s) => s.types.some((t) => filterTypes.has(t)));
      }
      status.textContent = autoSkip
        ? 'Trying another stream\u2026'
        : `Searching ${candidatePool.length} ${candidatePool.length === 1 ? 'source' : 'sources'}\u2026`;
      const lastIndex = candidatePool.findIndex(({ id }) => id === lastSource);
      let last = lastIndex >= 0 ? candidatePool.splice(lastIndex, 1)[0] : null;

      const controller = new AbortController();
      let sourceTimer = null;
      const cancel = () => {
        clearTimeout(deadline);
        clearTimeout(sourceTimer);
        controller.abort();
      };
      const deadline = setTimeout(cancel, SURPRISE_DEADLINE_MS);
      cancelRequest = cancel;
      let chosen = null;
      try {
        while ((candidatePool.length || last) && !controller.signal.aborted) {
          const index = Math.floor(randomNumber() * candidatePool.length);
          const source = candidatePool.length ? candidatePool.splice(index, 1)[0] : last;
          if (source === last) last = null;
          const attempt = new AbortController();
          sourceTimer = setTimeout(() => attempt.abort(), SOURCE_DEADLINE_MS);
          try {
            const item = await catalogScheduler.enqueue({
              sourceId: source.id,
              key: `surprise:${requestGen}`,
              priority: CATALOG_PRIORITY.USER,
              signal: AbortSignal.any([controller.signal, attempt.signal]),
              task: async ({ signal }) => {
                const opts = { limit: 20, signal, throwOnError: true };
                if (filterCountry) opts.country = filterCountry;
                if (filterTag) opts.tag = filterTag;
                const raw = await random(source.id, opts);
                const pool = raw.filter(passesHealthy);
                if (!pool.length) return null;
                const fresh = currentId ? pool.filter((entry) => entry.id !== currentId) : pool;
                const pickFrom = fresh.length ? fresh : pool;
                return pickFrom[Math.floor(randomNumber() * pickFrom.length)];
              },
            }).catch(() => null);
            if (item && canPlay(item)) {
              chosen = item;
              break;
            }
          } finally {
            clearTimeout(sourceTimer);
            sourceTimer = null;
          }
        }
      } finally {
        cancel();
        if (cancelRequest === cancel) cancelRequest = null;
      }
      if (activeRequest !== requestGen || !isActive()) return;
      if (playbackActionCount() !== actionCount) {
        status.textContent = '';
        return;
      }
      if (chosen && canPlay(chosen)) {
        lastPick = { ...chosen };
        lastSource = chosen.source;
        status.textContent = selectionText(chosen);
        syncBrokenNextVisibility();
        armConnectWatchdog(lastPick);
        play(lastPick).catch(() => {});
      } else {
        status.textContent = 'No matching item was returned by the selected sources.';
      }
    } catch (error) {
      if (error?.name !== 'AbortError') console.warn('Surprise me failed:', error);
      if (activeRequest === requestGen && isActive()) {
        status.textContent = 'Something went wrong. Try again.';
      }
    } finally {
      if (activeRequest === requestGen) {
        activeRequest = null;
        syncTimingUi();
        syncAutoTimer();
      }
    }
  }

  nextBtn.addEventListener('click', () => { surprise(); });
  const unregisterBrokenNext = registerBrokenNextProvider((item) => (
    isActive() && Boolean(lastPick) && (item?.id || getCurrentItem()?.id) === lastPick.id
  ));
  const unsubscribe = subscribe('player-broken-next', () => {
    if (isActive() && lastPick && getCurrentItem()?.id === lastPick.id) surprise({ autoSkip: true });
  });
  const unsubscribeFailed = subscribe('playback-failed', (payload) => {
    if (!isActive() || isLoading() || !lastPick) return;
    const failedId = payload?.item?.id || getCurrentItem()?.id || '';
    if (failedId && failedId !== lastPick.id) return;
    skipUnavailable('Unavailable \u2014 trying next\u2026', lastPick.id);
  });
  const unsubscribeItem = subscribe('current-item', () => {
    if (!isLoading()) syncPick();
    autoTimer.reset();
    syncAutoTimer();
  });
  const unsubscribePlaying = subscribe('playing-change', () => {
    if (isPlaying() && lastPick && getCurrentItem()?.id === lastPick.id) {
      clearWatchdogs();
      consecutiveSkips = 0;
    }
    syncAutoTimer();
  });
  const unsubscribePlaylists = subscribe('playlists-change', () => {
    if (!isLoading() && lastPick?.source === 'playlist' && status.textContent.startsWith('Selected from ')) syncPick();
  });
  const unsubscribeFavorites = subscribe('favorites-change', () => {
    syncSettings();
  });
  const unsubscribeEnded = subscribe('media-ended', () => {
    if (isActive() && timerState.seconds > 0 && !isLoading()) surprise();
  });
  const unsubscribeQueueEnded = subscribe('computer-queue-ended', () => {
    if (isActive() && timerState.seconds > 0 && !isLoading()) surprise();
  });
  autoTimer.setIntervalSeconds(isSwitchOn() ? timerState.seconds : 0);
  syncSettings();
  syncPick();
  syncTimingUi();
  syncAutoTimer();

  return {
    start: () => surprise(),
    syncSettings,
    destroy() {
      destroyed = true;
      activeRequest = null;
      if (!isSwitchOn()) lastPick = null;
      clearWatchdogs();
      autoTimer.destroy();
      cancelRequest?.();
      cancelRequest = null;
      unregisterBrokenNext();
      unsubscribe();
      unsubscribeFailed();
      unsubscribeItem();
      unsubscribePlaying();
      unsubscribePlaylists();
      unsubscribeFavorites();
      unsubscribeEnded();
      unsubscribeQueueEnded();
      host.replaceChildren();
    },
  };
}
