/** The Visualizer tab, the Tuner and Now Playing share a lazy-loaded Visualizer mount. */
import { getState, saveSettings, subscribe } from '../lib/state.js';
import {
  artworkSourceFor, isArtworkRelayUrl, isStationImageSource, playlistCoverSourceFor, resolveArtworkRelay,
} from '../lib/artwork.js';
import { stationImageUrl } from '../lib/station-images.js';
import { getAudioSignal, getNowPlaying } from '../lib/player.js';
import { NOW_PLAYING_EVENT, normalizeSongTitle } from '../lib/now-playing.js';
import { getBrowserState, isBrowserPlayingAudio, makeLiveBrowserItem, subscribeBrowserState } from '../lib/browser-client.js';
import { TUNER_BACKGROUND_RELEASED, tunerBackgroundWanted } from '../lib/tuner-background.js';
import { nowPlayingVisualizerWanted, prefersReducedMotion } from '../lib/now-playing-background.js';
import { hostVisualizer, visualizerHolder } from '../lib/visualizer-slot.js';

const defaultLoad = () => import('../visualizer/visualizer.js');
let loadVisualizer = defaultLoad;

/** Same-origin pictures the 3D overlay can read as they are. */
const SAME_ORIGIN_ART = /^\/api\/v1\/(assets|computer\/art)\//;

/** What plays the sound now: the Browser tab (when the player is idle) or
 *  the player's item. */
function artworkItem(state) {
  const item = state().currentItem;
  if (!item && isBrowserPlayingAudio()) return makeLiveBrowserItem(getBrowserState());
  return item || null;
}

/** The cover of what plays now, as found (any address). */
export function currentArtworkUrl(state = getState) {
  const item = artworkItem(state);
  return artworkSourceFor(item) || item?.thumbnail || item?._extra?.artworkUrl || '';
}

/** The cover of what plays now as an address the 3D overlay can read: a
 *  same-origin asset or Computer picture as it is, the user's station
 *  picture through its authenticated blob, any other cover through the
 *  app's artwork relay. '' when there is none. */
export async function resolveCurrentArtworkUrl(state = getState, url = currentArtworkUrl(state)) {
  const wanted = String(url || '').trim();
  if (!wanted) return '';
  if (SAME_ORIGIN_ART.test(wanted) || isArtworkRelayUrl(wanted)) return wanted;
  if (isStationImageSource(wanted)) return stationImageUrl(wanted);
  if (!/^https?:\/\//i.test(wanted)) return '';
  const item = artworkItem(state);
  if (!item) return '';
  // A copy: the relay answer never changes the item the player holds.
  const copy = await resolveArtworkRelay({ ...item, thumbnail: wanted });
  if (isArtworkRelayUrl(copy?.thumbnail)) return copy.thumbnail.trim();
  const cover = playlistCoverSourceFor(item);
  return cover ? stationImageUrl(cover) : '';
}

/** The separator of a station's "Artist - Song" title: a spaced hyphen, en or em dash. */
const ICY_SPLIT = new RegExp(`\\s+[-${String.fromCharCode(0x2013, 0x2014)}]\\s+`);
const DOT = ` ${String.fromCharCode(0xb7)} `;
const plain = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** Live media: a radio station, a live delivery, or an item a station announces songs for. */
function liveItem(item, icy) {
  return Boolean(icy) || item.type === 'radio' || item.kind === 'radio' || item.delivery === 'live'
    || item.isLive === true || item.live === true || item.source === 'radio-browser';
}

/**
 * What plays now, for the Visualizer's Track Toast (visualizer/track-toast.js):
 * null when nothing plays, else { id, title, subtitle, station, artworkUrl,
 * isLiveRadio, icyTitle }.
 *
 * One format everywhere: `title` is the song (or item) name, `subtitle` the
 * context line. Live radio with an announced song (ICY StreamTitle): "Artist
 * - Song" is split at its first spaced dash into title "Song" and subtitle
 * "Artist . Station"; a song title without that separator stays whole, with
 * the station as subtitle. Without a song: the station's name as title.
 * Computer tracks and audiobooks: title, then artist (or episode) and album.
 * Browser audio: the page's media title, then its artist or site.
 */
export function currentTrackInfo(state = getState, nowPlaying = getNowPlaying) {
  const item = artworkItem(state);
  if (!item) return null;
  const info = trackInfoOf(item, nowPlaying);
  // Not enumerable: the Track Toast's shape (and its tests) stay as they are.
  if (info) Object.defineProperty(info, 'sourceKind', { value: trackSourceKind(item, info.isLiveRadio), enumerable: false });
  return info;
}

/**
 * Where what plays comes from, for the Visualizer's Source Auto-Pick
 * (visualizer/shows.js): 'radio' (live), 'browser' (the Browser tab),
 * 'audiobook', 'local' (Computer files), or 'other' (podcasts, Internet
 * Archive, PeerTube and the rest).
 */
export function trackSourceKind(item, isLiveRadio = false) {
  if (!item) return 'other';
  if (isLiveRadio) return 'radio';
  const computer = item._extra?.computer;
  if (item._extra?.browser || item.source === 'browser') return 'browser';
  if (item.type === 'audiobook' || item.kind === 'audiobook' || item.source === 'librivox'
    || computer?.kind === 'audiobook' || computer?.mediaType === 'audiobook') return 'audiobook';
  if (computer || item.source === 'computer') return 'local';
  return 'other';
}

function trackInfoOf(item, nowPlaying) {
  const id = plain(item.id) || plain(item.url) || plain(item.stream_url) || plain(item.title);
  const name = plain(item.title);
  let song = null;
  try { song = nowPlaying?.() || null; } catch (_) { song = null; }
  const icyTitle = song && item.id && song.itemId === item.id ? normalizeSongTitle(song.title) : '';
  if (!name && !icyTitle) return null;
  const isLiveRadio = liveItem(item, icyTitle);
  const artworkUrl = artworkSourceFor(item) || item.thumbnail || item._extra?.artworkUrl || '';
  if (isLiveRadio) {
    const station = name;
    if (!icyTitle) return { id, title: station, subtitle: '', station, artworkUrl, isLiveRadio, icyTitle };
    const match = icyTitle.match(ICY_SPLIT);
    const artist = match ? icyTitle.slice(0, match.index).trim() : '';
    const track = match ? icyTitle.slice(match.index + match[0].length).trim() : '';
    if (artist && track) {
      return { id, title: track, subtitle: [artist, station].filter(Boolean).join(DOT), station, artworkUrl, isLiveRadio, icyTitle };
    }
    return { id, title: icyTitle, subtitle: station, station, artworkUrl, isLiveRadio, icyTitle };
  }
  const computer = item._extra?.computer;
  const browser = item._extra?.browser;
  const subtitle = computer
    ? [plain(computer.episodeTitle ?? computer.artist), plain(computer.album)].filter(Boolean).join(DOT)
    : plain(browser?.artist) || plain(browser?.site);
  return { id, title: name, subtitle, station: '', artworkUrl, isLiveRadio, icyTitle };
}

export function setVisualizerLoaderForTests(loader) {
  loadVisualizer = loader || defaultLoad;
}

export function showVisualizer(host, owner, {
  doc = globalThis.document,
  load = loadVisualizer,
  state = getState,
  on = subscribe,
  onBrowser = subscribeBrowserState,
  save = saveSettings,
  signal = getAudioSignal,
  nowPlaying = getNowPlaying,
  mountOptions = {},
  onError,
} = {}) {
  return hostVisualizer(host, {
    owner, doc, load, onError,
    options: () => ({
      signal: signal(),
      getSettings: () => state().settings,
      saveSettings: save,
      subscribeSettings: (fn) => on('settings-change', fn),
      keepIdling: ({ background }) => background && (state().isPlaying === true || isBrowserPlayingAudio()),
      getArtworkUrl: () => currentArtworkUrl(state),
      resolveArtworkUrl: (url) => resolveCurrentArtworkUrl(state, url),
      subscribeArtwork: (fn) => on('current-item', fn),
      getTrackInfo: () => currentTrackInfo(state, nowPlaying),
      subscribeTrackInfo: (fn) => {
        const offItem = on('current-item', () => fn());
        const offSong = on(NOW_PLAYING_EVENT, () => fn());
        const offBrowser = onBrowser?.((next, prev) => {
          if (state().currentItem) return;
          if (!prev
            || next?.playing_audio !== prev?.playing_audio
            || next?.media_title !== prev?.media_title
            || next?.title !== prev?.title
            || next?.artist !== prev?.artist
            || next?.url !== prev?.url
            || next?.artwork !== prev?.artwork
            || next?.favicon !== prev?.favicon) {
            fn();
          }
        });
        return () => { offItem?.(); offSong?.(); offBrowser?.(); };
      },
      ...mountOptions,
    }),
  });
}

let leaveTab = null;

export function renderVisualizer(host, options) {
  leaveTab?.();
  const release = showVisualizer(host, 'tab', {
    ...options,
    onError(root) {
      root.innerHTML = '<div class="boot-state"><p>The visualizer could not be loaded.</p></div>';
    },
  });
  const state = options?.state || getState;
  const on = options?.on || subscribe;
  const unsubscribe = on('mode-change', (mode) => {
    if (mode !== 'visualizer') {
      const browserPlaying = isBrowserPlayingAudio();
      leaveTab(
        (mode === 'tuner'
          && TUNER_BACKGROUND_RELEASED
          && tunerBackgroundWanted(state(), { browserPlaying }))
        || (mode === 'now-playing'
          && nowPlayingVisualizerWanted(state(), { browserPlaying, reducedMotion: prefersReducedMotion() })),
      );
    }
  });
  leaveTab = (handoff = false) => {
    unsubscribe();
    leaveTab = null;
    release(handoff);
  };
}

export function visualizerMounted() { return visualizerHolder() === 'tab'; }
