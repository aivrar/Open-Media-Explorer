import { isEqStation, loadEqState, saveEqState } from './eq-store.js';
import { favoriteNamesSnapshot } from './favorite-names.js';
import { getPlaylistItems, getPlaylists, loadPlaylists, playlistsLoaded } from './playlists.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit, favoritesLoaded, getState, subscribe } from './state.js';

export function eqStations(favorites, playlists, names = new Map()) {
  const stations = new Map();
  function add(item, list, favorite = false, playlistId = '') {
    if (!item.id || item.id.length > 512 || !isEqStation(item)) return;
    if (!stations.has(item.id)) {
      stations.set(item.id, {
        id: item.id, name: favorite && names.get(item.id) || item.title || 'Untitled station',
        type: item.type === 'tv' ? 'TV' : 'Radio', original: item.title, lists: new Set(), favorite, playlistIds: new Set(),
      });
    }
    stations.get(item.id).lists.add(list);
    if (playlistId) stations.get(item.id).playlistIds.add(playlistId);
  }
  for (const item of favorites) add(item, 'Favorites', true);
  for (const playlist of playlists) {
    for (const item of playlist.items) add(item, playlist.name || 'My Playlists', false, playlist.id);
  }
  return stations;
}

export function savedEqStations() {
  return eqStations(getState().favorites, getPlaylists(), favoriteNamesSnapshot().names);
}

export function trackEqStations() {
  let active = true;
  // A Browse pin need never have been in a saved list. Only remove IDs
  // observed leaving their last collection, including audio and video.
  function savedIds() {
    const ids = new Set(getState().favorites.map(item => item.id));
    for (const item of getPlaylistItems()) ids.add(item.id);
    return ids;
  }
  let previous = savedIds();
  function prune() {
    if (!active || !favoritesLoaded() || !playlistsLoaded()) return;
    const eq = loadEqState();
    const current = savedIds();
    const removed = Object.keys(eq.assignments).filter(id => previous.has(id) && !current.has(id));
    if (!removed.length) {
      previous = current;
      return;
    }
    for (const id of removed) delete eq.assignments[id];
    let failed = false;
    saveEqState(eq, undefined, () => { failed = true; });
    previous = failed ? new Set([...current, ...removed]) : current;
    if (failed) return;
    scheduleProfileHandoff();
    emit('eq-change', { immediate: removed.includes(getState().currentItem?.id) });
  }
  function reconcile() {
    if (playlistsLoaded()) prune();
    else if (Object.keys(loadEqState().assignments).length) loadPlaylists().catch(() => {});
  }
  const offPlaylists = subscribe('playlists-change', prune);
  const offFavorites = subscribe('favorites-change', reconcile);
  reconcile();
  return () => {
    active = false;
    offPlaylists();
    offFavorites();
  };
}
