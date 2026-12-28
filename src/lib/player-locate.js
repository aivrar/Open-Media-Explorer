import { isComputerItem } from './item-model.js';
import { getState, isFavorite } from './state.js';
import { savedPlaylistStation } from './playlists.js';
import { SOURCE_IDS } from './sources.js';
import { isAudiobook, isAudioSnippet } from './computer-catalog.js';
import { layoutTabLabel, mediaDestination } from './layout-config.js';

export function computerDestination(settings, item) {
  // The player has a normalized item, Library's detail action has a file entry.
  const info = item._extra?.computer;
  const book = info ? info.kind === 'Audiobook' : isAudiobook(item);
  const snippet = isAudioSnippet(info ? { kind: item.type, duration: info.duration } : item);
  const tab = item.type === 'video' || item.kind === 'video' ? 'movies'
    : book && !snippet ? 'audiobooks' : 'music';
  return mediaDestination(settings, 'computer', tab);
}

export function stationDestination(settings, item) {
  return mediaDestination(settings, 'library', item.type === 'radio' || item.type === 'tv' ? item.type : null);
}

export function stationLocation(item, favorite = isFavorite) {
  if (!item?.id || isComputerItem(item) || item.source === 'browser' || item.stream_kind === 'web'
      || item.delivery === 'browser' || item._extra?.computer?.ephemeral
      || !(item.delivery === 'live' || item.source === 'playlist' || ['radio', 'tv'].includes(item.type)
        || (['audio', 'video'].includes(item.type) && item.delivery !== 'on-demand'))) return null;
  if (favorite(item.id)) return { source: 'favorites', label: 'Show in Favorites', item };
  const saved = savedPlaylistStation(item);
  if (saved) return {
    source: 'playlists', label: 'Show in My Playlists', item: saved, playlistId: saved._extra.playlistId,
  };
  return { source: SOURCE_IDS.includes(item.source) ? item.source : 'all', label: 'Show in Library', item };
}

export const PLAYER_LOCATE_LABEL = 'Show in Computer';

export function locateLabel(settings, item, favorite = isFavorite) {
  if (isComputerItem(item)) {
    if (item._extra?.computer?.ephemeral || (!settings?.uiLayout?.customized && settings?.tabsShown?.computer === false)) return '';
    const target = computerDestination(settings, item);
    return target === 'computer' ? PLAYER_LOCATE_LABEL : 'Show in ' + layoutTabLabel(target);
  }
  const location = stationLocation(item, favorite);
  if (!location) return '';
  const target = stationDestination(settings, location.item);
  return target === 'library' ? location.label : 'Show in ' + layoutTabLabel(target);
}

export function bindPlayerLocate({
  doc = document, getCurrentItem, subscribe, library, canLocate = () => true, browserLeading, onLocate,
} = {}) {
  const art = doc.querySelector?.('#player-bar .player-art-box');
  const title = doc.getElementById?.('player-title');
  if (!art || !title || typeof onLocate !== 'function') return { sync() {}, destroy() {} };
  let on = '';
  let snapshot = library?.getComputerLibrary();

  function setEnabled(next) {
    if (next === on) return;
    on = next;
    for (const node of [art, title]) {
      node.classList.toggle('is-locatable', Boolean(on));
      if (on) {
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        if (node === title) {
          node.setAttribute('aria-description', on);
          node.setAttribute('title', title.textContent ? `${title.textContent} (${on})` : on);
        } else {
          node.setAttribute('aria-label', on);
          node.setAttribute('title', on);
        }
      } else if (node === title && browserOwnsBar()) {
        // The Browser leads the bar: its title is a button of its own.
        node.removeAttribute('aria-description');
        node.removeAttribute('aria-label');
      } else {
        for (const name of ['role', 'tabindex', 'aria-label', 'aria-description', 'title']) node.removeAttribute(name);
        if (node === title && title.textContent) title.title = title.textContent;
      }
    }
  }

  function sync() {
    if (browserOwnsBar()) return setEnabled('');
    const item = getCurrentItem?.();
    const label = locateLabel(getState().settings, item);
    if (!isComputerItem(item)) return setEnabled(label);
    const id = !item._extra?.computer?.ephemeral
      && typeof item.id === 'string' && item.id.startsWith('computer:')
      ? item.id.slice('computer:'.length) : '';
    setEnabled(Boolean(id) && canLocate() === true
      && (!snapshot?.loaded || snapshot.items.some((entry) => entry.id === id)) ? label : '');
  }

  // A current-item event can precede the Browser handing its title back.
  // Recheck ownership at activation without changing the Browser's controls.
  const browserOwnsBar = () => browserLeading?.()
    ?? title.closest?.('#player-bar')?.classList?.contains?.('is-browser-playing');
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  for (const node of [art, title]) {
    let press;
    let dragged = false;
    node.addEventListener('pointerdown', (event) => {
      press = { x: event.clientX, y: event.clientY };
      dragged = false;
    }, options);
    const moved = (event) => press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5;
    node.addEventListener('pointermove', (event) => {
      if (event.buttons && moved(event)) dragged = true;
    }, options);
    node.addEventListener('dragstart', () => { dragged = true; }, options);
    node.addEventListener('click', (event) => {
      const afterDrag = event.detail > 0 && (dragged || moved(event));
      press = null;
      sync();
      if (on && !browserOwnsBar() && !event.defaultPrevented && !afterDrag) onLocate(getCurrentItem());
    }, options);
    node.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.target !== node || event.altKey || event.ctrlKey || event.metaKey
          || event.shiftKey || (event.key !== 'Enter' && event.key !== ' ')) return;
      sync();
      if (!on || browserOwnsBar()) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onLocate(getCurrentItem());
    }, options);
  }
  const unsubscribe = [
    subscribe?.('current-item', sync),
    subscribe?.('settings-change', sync),
    subscribe?.('favorites-change', sync),
    subscribe?.('playlists-change', sync),
    subscribe?.('browser-bar-change', sync),
    library?.subscribeComputerLibrary((next) => {
      const changed = next.items !== snapshot?.items || next.loaded !== snapshot?.loaded;
      snapshot = next;
      if (changed) sync();
    }),
  ];
  sync();
  return {
    sync,
    destroy() {
      listeners.abort();
      setEnabled('');
      for (const off of unsubscribe) off?.();
    },
  };
}
