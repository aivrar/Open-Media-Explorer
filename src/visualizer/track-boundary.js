/**
 * Where one stretch of listening ends, for the music readings (index.js):
 * the mood, the tone, the song structure, the choreography and the
 * Conductor start afresh at each of these, once.
 *
 *   hard      the signal's version moved: another item or media element
 *             (the tempo is forgotten too).
 *   boundary  a new song inside the same sound: a gapless handoff (the
 *             signal's handoffTime moved), a station's new ICY song title,
 *             or a new title on the same Browser page. Soft: the tempo is
 *             kept as a prior for a seamless handoff; the build-ups, drops
 *             and mood history of the song before are let go.
 *   soft      a gap in the same sound: a new analyser tap (a pause, mute,
 *             hidden window), or readable sound after none or after more
 *             than `gapS` without a frame.
 *
 * Only the strongest one of a frame is given back, so a normal change of
 * item (its version moves, and its title with it) is one reset, never two.
 * A title only counts as a new song when the item stays the same and it
 * had a song title before (a station's first title is not a new song).
 * Light: no timer; a title change only marks the next frame.
 */

export const HARD_MUSIC_RESET = Object.freeze({ hard: true, boundary: false });
export const BOUNDARY_MUSIC_RESET = Object.freeze({ hard: false, boundary: true });
export const SOFT_MUSIC_RESET = Object.freeze({ hard: false, boundary: false });

const plain = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** What names the song playing in track info `info` (currentTrackInfo):
 *  a station's ICY title, else its title and subtitle. '' when unknown. */
export function trackSongKey(info) {
  if (!info || typeof info !== 'object') return '';
  if (info.isLiveRadio && info.sourceKind !== 'browser') return plain(info.icyTitle);
  const title = plain(info.title);
  const subtitle = plain(info.subtitle);
  return title || subtitle ? `${title}|${subtitle}` : '';
}

/**
 * @param {object} [options]
 *   gapS (seconds without a frame that make a gap), getTrackInfo(),
 *   subscribeTrackInfo(fn) (returns an unsubscribe)
 * @returns {{ note(source, nowSec), noteTrackInfo(), destroy(), stats }}
 *   note(): one frame's signal source; HARD_, BOUNDARY_ or SOFT_MUSIC_RESET,
 *   or null (nothing to start afresh).
 */
export function createSoundWatch({ gapS = 1.5, getTrackInfo = null, subscribeTrackInfo = null } = {}) {
  let version = null;
  let tap = null;
  let active = false;
  let heardAt = Number.NaN;
  let handoff;
  let item = null;
  let song = '';
  let newSong = false;
  let unsubscribe = null;
  let destroyed = false;
  const stats = {
    hard: 0, boundary: 0, soft: 0, titles: 0,
  };

  function readInfo() {
    if (typeof getTrackInfo !== 'function') return null;
    try { return getTrackInfo() || null; } catch (_) { return null; }
  }
  /** The track info may have changed: a new song in the same item marks the next frame. */
  function noteTrackInfo() {
    if (destroyed) return;
    const info = readInfo();
    const id = info ? plain(String(info.id ?? '')) : '';
    // A momentary null/empty hiccup mid-stream leaves the item's last song intact.
    if (!id) return;
    const key = trackSongKey(info);
    if (id !== item) {
      // Another item: its own reset (the version, or the handoff).
      item = id;
      song = key;
      newSong = false;
      return;
    }
    if (!key || key === song) return;
    if (song) {
      newSong = true;
      stats.titles += 1;
    }
    song = key;
  }

  function note(source, nowSec) {
    if (!source) return null;
    const nextVersion = source.version;
    const nextTap = source.tapVersion;
    const on = source.active === true;
    const rawAt = source.handoffTime;
    const at = rawAt === null || rawAt === undefined || rawAt === '' ? Number.NaN : Number(rawAt);
    const gap = Number.isFinite(heardAt) && nowSec - heardAt > gapS;
    let reset = null;
    if (version !== null) {
      if (nextVersion !== version) reset = HARD_MUSIC_RESET;
      else if (Number.isFinite(at) && !Object.is(at, handoff)) reset = BOUNDARY_MUSIC_RESET;
      else if (on && newSong) reset = BOUNDARY_MUSIC_RESET;
      else if (nextTap !== tap || (on && (!active || gap))) reset = SOFT_MUSIC_RESET;
    }
    // One reset a frame: a new song noted with it is spent.
    if (reset || version === null) newSong = false;
    if (reset === HARD_MUSIC_RESET) stats.hard += 1;
    else if (reset === BOUNDARY_MUSIC_RESET) stats.boundary += 1;
    else if (reset) stats.soft += 1;
    version = nextVersion;
    tap = nextTap;
    active = on;
    handoff = Number.isFinite(at) ? at : handoff;
    if (on) heardAt = nowSec;
    return reset;
  }

  noteTrackInfo();
  if (typeof subscribeTrackInfo === 'function') {
    try { unsubscribe = subscribeTrackInfo(() => noteTrackInfo()) || null; } catch (_) { unsubscribe = null; }
  }

  return {
    note,
    noteTrackInfo,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try { unsubscribe?.(); } catch (_) {}
      unsubscribe = null;
    },
    stats,
  };
}
