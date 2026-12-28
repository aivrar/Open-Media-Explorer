/** Duration, live growth and seekability. No per-player state is stored here. */
import { stationAddressIndex } from './station-stream-addresses.js';
import { playClock } from './play-clock.js';

/** True for media with a finite length (a file, a podcast episode), which the
 *  seek bar can move along; false for a live stream. */
export function hasSeekableLength(duration) {
  return Number.isFinite(duration) && duration > 0;
}

/**
 * When a reported length counts as growing like a live stream's (for items
 * listed neither as live nor as on demand): it grew on at least `steps`
 * separate updates (each by `minStepSeconds` or more), the first of the
 * lengths and the latest growth are `spanMs` or more apart, and it grew by
 * about the time that passed (between `minPace` and `maxPace` times it). A
 * file whose length is corrected once or twice while it downloads is not
 * growing; a live HLS list whose end moves on with each segment is.
 */
export const LIVE_GROWTH = Object.freeze({ steps: 3, spanMs: 10_000, minStepSeconds: 0.5, minPace: 0.5, maxPace: 2 });

function lengthTrack(length, at) {
  return { firstLength: length, firstAt: at, lastLength: length, steps: 0, growing: false };
}

/**
 * Follows the lengths one start of an item reports (`at`: a clock in ms);
 * returns the next track. Once growing, it stays so for that start. A length
 * that gets shorter starts the watch again from there.
 */
export function trackLengthGrowth(track, duration, at) {
  if (!(Number.isFinite(duration) && duration > 0) || !Number.isFinite(at)) return track || null;
  if (!track) return lengthTrack(duration, at);
  if (track.growing) return track;
  if (duration <= track.lastLength - LIVE_GROWTH.minStepSeconds) return lengthTrack(duration, at);
  if (duration < track.lastLength + LIVE_GROWTH.minStepSeconds) return track;
  const steps = track.steps + 1;
  const span = (at - track.firstAt) / 1000;
  const grown = duration - track.firstLength;
  const growing = steps >= LIVE_GROWTH.steps && span * 1000 >= LIVE_GROWTH.spanMs
    && grown >= span * LIVE_GROWTH.minPace && grown <= span * LIVE_GROWTH.maxPace;
  return { ...track, lastLength: duration, steps, growing };
}

/** An item listed as live media: a radio or TV station, or a live delivery. */
export function listedLive(delivery, type) {
  return delivery === 'live' || (delivery !== 'on-demand' && (type === 'radio' || type === 'tv'));
}

/**
 * What the player bar shows for the media playing now. `live`: no seek bar
 * and no length, and the time label shows the time played (play-clock.js),
 * because a live stream's own position means nothing to the listener (a
 * sliding live window, or a broadcast clock: "498673:51:06"). `seekable`:
 * a seek bar and the length.
 *
 * In this order:
 * 1. An item listed as on demand (a film, a podcast episode) is never live,
 *    whatever hls.js or dash.js report.
 * 2. An item listed as live (a radio or TV station, a live delivery) is live
 *    from the start, while the player is still finding out, so its seek bar
 *    never shows and then goes. The player's word that the stream is a
 *    complete recording gives it a seek bar: hls.js (`details.live` false: a
 *    VOD or ended list) or dash.js (static). Played directly (`direct`: no
 *    hls.js, no dash.js; a playlist entry listed as a station may point at a
 *    plain MP3), it is a recording once the element reports a finite length
 *    that is not growing. Native HLS can report a complete recording once
 *    it offers a seekable range with a finite duration.
 * 3. Any other item: what the HLS or DASH player reports, else an endless
 *    length or a length that keeps growing with the clock (LIVE_GROWTH).
 * A length not known yet gives no seek bar in any case.
 */
export function mediaTimeline({
  duration, delivery = '', type = '', hlsLive = null, dashLive = null, durationGrowing = false,
  direct = false,
} = {}) {
  let live;
  if (delivery === 'on-demand') live = false;
  else if (typeof hlsLive === 'boolean') live = hlsLive;
  else if (typeof dashLive === 'boolean') live = dashLive;
  else if (listedLive(delivery, type)) live = !direct || !hasSeekableLength(duration) || durationGrowing;
  else live = duration === Number.POSITIVE_INFINITY || durationGrowing;
  return { live, seekable: !live && hasSeekableLength(duration) };
}

/** Whether dash.js says the stream is live; null while it cannot tell. */
export function dashLiveNow(dashSession) {
  try {
    const value = dashSession?.isLive?.();
    return typeof value === 'boolean' ? value : null;
  } catch (_) {
    return null;
  }
}

/** Seconds the current item has played (play-clock.js); 0 before it has. */
export function playedSeconds(currentItem) {
  const played = playClock.played(currentItem?.id);
  return played == null ? 0 : played / 1000;
}

export function playingStationAddress(item, currentItem, playSession, mediaAdvancing, streamAddressesCurrent) {
  if (!mediaAdvancing || !item?.id || currentItem?.id !== item.id
      || !streamAddressesCurrent()) return null;
  return stationAddressIndex(item, playSession.candidate?.url);
}

export function canPauseVideoBuffer(playSession, getActiveEl, waitingForVideoFrame) {
  return !playSession.userPaused && !getActiveEl()?.ended && waitingForVideoFrame();
}

export function isHtmlMediaSeekable(el) {
  if (!el) return false;
  const ranges = el.seekable;
  if (ranges == null) return true;
  if (!(ranges.length > 0) || typeof ranges.end !== 'function' || typeof ranges.start !== 'function') return false;
  const end = ranges.end(ranges.length - 1);
  return Number.isFinite(end) && end > ranges.start(0);
}
