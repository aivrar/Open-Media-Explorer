/**
 * The Browser tab on the player bar: when the page's sound leads the bar,
 * its title, artwork and controls, the two-way volume and mute sync, and
 * the loopback bridge that feeds the sound meter. Made once per player.js
 * instance (createPlayerBrowserSync), so no state is shared between
 * instances. It never imports player.js; what it needs comes in through
 * `ctx`.
 */

import { emit, saveVolume } from './state.js';
import {
  STATION_IMAGE_CLASS, invalidateExpiredArtwork, isArtworkRelayUrl, resolveArtworkRelay,
} from './artwork.js';
import {
  markStationImageFailed, peekStationImageUrl, stationImageSourceFor, stationImageUrl,
} from './station-images.js';
import { artworkInitials, initialsHue } from './initials.js';
import { createBrowserAudioBridge } from './browser-audio.js';
import {
  cancelPendingBrowserSeek, cancelPendingBrowserVolumeSync, fetchBrowserAudioPcm, getBrowserState,
  getBrowserTimeline, inferredWebArtworkUrl, isBrowserAudible, makeLiveBrowserItem, pauseBrowserMedia,
  safeBrowserArtworkUrl, setBrowserVideoFlip, shortStableHash, subscribeBrowserState, syncBrowserEq, syncBrowserVolume,
} from './browser-client.js';
import { clampVolume } from './volume-stepper.js';
import { getEffectiveEq, loadEqState } from './eq-store.js';

const NATIVE_HANDOFF_GRACE_MS = 900;
const BROWSER_STOP_GRACE_MS = 3500;
export const BROWSER_BAR_CHANGE = 'browser-bar-change';
export const BROWSER_YIELD_HOME = 'browser-yield-home';

function cleanBrowserTitle(rawTitle, rawUrl) {
  let title = String(rawTitle || '').replace(/^\(\d+\)\s+/, '').trim();
  if (!title && rawUrl) {
    try { title = new URL(rawUrl).hostname.replace(/^www\./i, ''); } catch (_) { title = ''; }
  }
  return title || 'Browser audio';
}

function browserSiteLabel(rawUrl) {
  if (!rawUrl) return 'Browser';
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, '');
    return host ? `Browser \u00b7 ${host}` : 'Browser';
  } catch (_) {
    return 'Browser';
  }
}

export function createPlayerBrowserSync(ctx) {
  const {
    shared, setStationImageShown, isSilent, setMeta, syncFavButton, setTitleLine, syncVolumeUi,
    syncBrowserTimeline, audioSignal, stop,
  } = ctx;
  // The player bar and its elements (player-ui.js bindElements).
  let bar = null;
  let elements = null;

  function useElements(dom) {
    ({ bar, elements } = dom);
  }

  const browserAudioBridge = createBrowserAudioBridge({ fetchPcm: fetchBrowserAudioPcm });
  let nativeAudioFocusUntil = 0;
  let browserStopGraceUntil = 0;
  let browserStoppedNeedsEdge = false;
  let browserBarOwned = false;
  let browserBarUrl = '';
  let lastEmittedBrowserLeading = false;
  let browserTimelineTimer = 0;

  function stopBrowserTimelineTimer() {
    if (browserTimelineTimer) {
      clearInterval(browserTimelineTimer);
      browserTimelineTimer = 0;
    }
  }

  function syncBrowserTimelineLoop() {
    if (!isBrowserLeadingBar()) {
      stopBrowserTimelineTimer();
      return;
    }
    const bt = getBrowserTimeline();
    const shouldTick = !bt.paused && (bt.seekable || bt.live);
    if (!shouldTick) {
      stopBrowserTimelineTimer();
      return;
    }
    if (!browserTimelineTimer) {
      browserTimelineTimer = setInterval(() => {
        if (!isBrowserLeadingBar()) {
          stopBrowserTimelineTimer();
          return;
        }
        const cur = getBrowserTimeline();
        if (cur.paused || (!cur.seekable && !cur.live)) {
          stopBrowserTimelineTimer();
        }
        syncBrowserTimeline?.('browser-tick');
      }, 250);
      browserTimelineTimer?.unref?.();
    }
  }

  function notifyBrowserBarChange() {
    const leading = isBrowserLeadingBar();
    if (leading === lastEmittedBrowserLeading) return;
    lastEmittedBrowserLeading = leading;
    emit(BROWSER_BAR_CHANGE, leading);
  }

  function claimAudioFocusForNative() {
    browserBarOwned = false;
    browserBarUrl = '';
    stopBrowserTimelineTimer();
    cancelPendingBrowserSeek();
    notifyBrowserBarChange();
    emit(BROWSER_YIELD_HOME);
    const bState = getBrowserState();
    if (!bState.ready && !bState.playing_audio) return;
    nativeAudioFocusUntil = Date.now() + NATIVE_HANDOFF_GRACE_MS;
    void pauseBrowserMedia();
  }

  function isBrowserLeadingBar() {
    if (shared.currentItem) return false;
    if (browserBarOwned) return true;
    if (browserStoppedNeedsEdge || Date.now() < browserStopGraceUntil) return false;
    return isBrowserAudible();
  }

  let lastBrowserArtUrl = '';
  let browserArtReqSeq = 0;

  function setBrowserBarArtwork(rawUrl, label, liveItem = null) {
    const artUrl = safeBrowserArtworkUrl(rawUrl);
    const custom = liveItem ? stationImageSourceFor(liveItem) : '';
    setStationImageShown(custom);
    if (elements.artInitials) {
      elements.artInitials.textContent = artworkInitials(label) || 'WB';
      elements.artInitials.classList?.remove?.('is-emblem');
      elements.artInitials.style?.setProperty?.('--ph-hue', String(initialsHue(label)));
    }
    const clearBrowserArt = () => {
      if (elements.art) {
        elements.art.onload = null;
        elements.art.onerror = null;
        elements.art.removeAttribute?.('src');
        elements.art.classList?.remove?.('is-loaded', 'is-logo', STATION_IMAGE_CLASS);
        if (elements.art.style) elements.art.style.opacity = '0';
      }
      if (elements.artInitials) elements.artInitials.hidden = false;
    };
    const desiredKey = custom ? `custom:${custom}` : artUrl;
    if (!elements.art || !desiredKey) {
      lastBrowserArtUrl = '';
      browserArtReqSeq += 1;
      clearBrowserArt();
      return;
    }
    if (desiredKey === lastBrowserArtUrl && elements.art.classList?.contains?.('is-loaded')) return;
    lastBrowserArtUrl = desiredKey;
    const seq = ++browserArtReqSeq;
    if (elements.artInitials) elements.artInitials.hidden = false;
    elements.art.classList?.remove?.('is-loaded', 'is-logo', STATION_IMAGE_CLASS);
    if (elements.art.style) elements.art.style.opacity = '0';

    const loadRemoteArt = (retried = false) => {
      if (!artUrl || seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
      const proxyItem = { id: `browser-bar:${shortStableHash(artUrl)}`, source: 'browser', thumbnail: artUrl };
      void resolveArtworkRelay(proxyItem, { priority: 20 }).then(() => {
        if (seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
        const relayUrl = isArtworkRelayUrl(proxyItem.thumbnail) ? proxyItem.thumbnail.trim() : '';
        if (!relayUrl || !elements.art) return;
        elements.art.onload = () => {
          if (seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
          elements.art.classList?.remove?.(STATION_IMAGE_CLASS);
          elements.art.classList?.add?.('is-loaded');
          if (elements.art.style) elements.art.style.opacity = '1';
          if (elements.artInitials) elements.artInitials.hidden = true;
        };
        elements.art.onerror = () => {
          if (seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
          elements.art.classList?.remove?.('is-loaded', STATION_IMAGE_CLASS);
          if (elements.art.style) elements.art.style.opacity = '0';
          if (elements.artInitials) elements.artInitials.hidden = false;
          if (!retried && invalidateExpiredArtwork(proxyItem)) {
            loadRemoteArt(true);
          }
        };
        elements.art.src = relayUrl;
      }).catch(() => {});
    };

    if (custom) {
      const showCustom = (url) => {
        if (seq !== browserArtReqSeq || lastBrowserArtUrl !== desiredKey || !isBrowserLeadingBar() || !elements.art) return;
        elements.art.onload = () => {
          if (seq !== browserArtReqSeq || lastBrowserArtUrl !== desiredKey || !isBrowserLeadingBar()) return;
          elements.art.classList?.add?.('is-loaded', STATION_IMAGE_CLASS);
          if (elements.art.style) elements.art.style.opacity = '1';
          if (elements.artInitials) elements.artInitials.hidden = true;
        };
        elements.art.onerror = () => {
          if (seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
          markStationImageFailed(custom);
          elements.art.classList?.remove?.('is-loaded', STATION_IMAGE_CLASS);
          if (elements.art.style) elements.art.style.opacity = '0';
          if (elements.artInitials) elements.artInitials.hidden = false;
          if (artUrl) {
            lastBrowserArtUrl = artUrl;
            loadRemoteArt(false);
          }
        };
        elements.art.src = url;
      };
      const ready = peekStationImageUrl(custom);
      if (ready) {
        showCustom(ready);
      } else {
        stationImageUrl(custom).then(showCustom, () => {
          if (seq !== browserArtReqSeq || !isBrowserLeadingBar()) return;
          markStationImageFailed(custom);
          if (artUrl) {
            lastBrowserArtUrl = artUrl;
            loadRemoteArt(false);
          }
        });
      }
      return;
    }

    loadRemoteArt(false);
  }

  function syncMuteButtonForBrowser(muted, pct = Number(elements?.vol?.value ?? 80)) {
    if (!elements?.mute) return;
    const isMutedNow = Boolean(muted);
    elements.mute.title = isMutedNow ? 'Unmute' : 'Mute';
    elements.mute.setAttribute('aria-label', elements.mute.title);
    elements.mute.setAttribute('aria-pressed', isMutedNow ? 'true' : 'false');
    elements.mute.dataset.silent = String(isSilent(isMutedNow, pct));
  }

  function syncIdleOrBrowserBar() {
    if (!bar || !elements) return;
    const bState = getBrowserState();
    const browserLeading = isBrowserLeadingBar();
    if (!browserLeading && shared.currentItem) {
      stopBrowserTimelineTimer();
      lastBrowserArtUrl = '';
      if (bar.classList.contains('is-browser-playing')) setMeta(shared.currentItem);
      return;
    }
    bar.classList.toggle('is-idle', !browserLeading);
    bar.classList.toggle('is-browser-playing', browserLeading);
    ctx.applyBarVisibility?.();
    syncFavButton();
    if (elements.source) {
      elements.source.classList?.remove?.('is-song');
      elements.source.title = '';
    }
    if (browserLeading) {
      const playing = bState.playing_audio === true && bState.muted !== true;
      const label = cleanBrowserTitle(bState.media_title || bState.title, bState.url);
      const site = browserSiteLabel(bState.url);
      const artist = String(bState.artist || '').trim();
      const baseSource = artist ? `${artist} \u00b7 ${site}` : site;
      const suffix = bState.muted ? ' \u00b7 Muted' : (!playing ? ' \u00b7 Paused' : '');
      if (elements.title) {
        setTitleLine(label);
        elements.title.title = `${label} (click to open Browser)`;
        elements.title.setAttribute?.('role', 'button');
        elements.title.setAttribute?.('tabindex', '0');
      }
      if (elements.source) elements.source.textContent = `${baseSource}${suffix}`;
      if (elements.play) {
        elements.play.hidden = false;
        elements.play.disabled = false;
        const action = playing ? 'Pause' : 'Play';
        elements.play.title = action;
        elements.play.setAttribute('aria-label', action);
        elements.play.setAttribute('aria-pressed', playing ? 'true' : 'false');
      }
      elements.iconPlay?.toggleAttribute?.('hidden', playing);
      elements.iconPause?.toggleAttribute?.('hidden', !playing);
      if (elements.stop) elements.stop.disabled = false;
      syncMuteButtonForBrowser(bState.muted);
      const liveItem = activeBarFavoriteItem();
      setBrowserBarArtwork(bState.artwork || inferredWebArtworkUrl(bState.url) || bState.favicon, label, liveItem);
    } else {
      lastBrowserArtUrl = '';
      if (elements.art) {
        elements.art.onload = null;
        elements.art.onerror = null;
        elements.art.removeAttribute?.('src');
        elements.art.classList?.remove?.('is-loaded', 'is-logo', STATION_IMAGE_CLASS);
        if (elements.art.style) elements.art.style.opacity = '0';
      }
      if (elements.title) {
        setTitleLine('Nothing playing');
        elements.title.title = '';
        if (!elements.title.classList?.contains?.('is-locatable')) {
          elements.title.removeAttribute?.('role');
          elements.title.removeAttribute?.('tabindex');
        }
      }
      if (elements.source) elements.source.textContent = '';
      if (elements.play) {
        elements.play.hidden = true;
        elements.play.disabled = true;
      }
      if (elements.stop) elements.stop.disabled = true;
      if (elements.audio && elements.mute) {
        const nativeMuted = Boolean(elements.audio.muted);
        elements.mute.title = nativeMuted ? 'Unmute' : 'Mute';
        elements.mute.setAttribute('aria-label', elements.mute.title);
        elements.mute.setAttribute('aria-pressed', nativeMuted ? 'true' : 'false');
        if (elements.vol) syncVolumeUi();
      }
      if (elements.artInitials) {
        elements.artInitials.textContent = '';
        elements.artInitials.classList?.add?.('is-emblem');
        elements.artInitials.hidden = false;
      }
    }
    syncBrowserTimeline?.('browser-bar');
    syncBrowserTimelineLoop();
  }

  /** The item the player bar's star is for: the current item, or the page the
   *  Browser plays while it leads the bar. */
  function activeBarFavoriteItem() {
    if (shared.currentItem) return shared.currentItem;
    if (!isBrowserLeadingBar()) return null;
    return makeLiveBrowserItem(getBrowserState());
  }

  let lastBrowserPageVolSeq = 0;

  function adoptBrowserVolume(pct) {
    cancelPendingBrowserVolumeSync();
    const v = Math.max(0, Math.min(1, pct / 100));
    const level = Math.round(v * 100);
    if (elements.vol) elements.vol.value = String(level);
    for (const el of [elements.audio, elements.standby, elements.video].filter(Boolean)) {
      if (el.dataset?.preFadeVol) { el.dataset.preFadeVol = String(v); continue; }
      if (clampVolume(Number(el.volume) * 100) !== level) el.volume = v;
    }
    saveVolume(v * 100);
    syncVolumeUi();
  }

  function stopBrowserFromBar() {
    browserStopGraceUntil = Date.now() + BROWSER_STOP_GRACE_MS;
    browserStoppedNeedsEdge = true;
    browserBarOwned = false;
    browserBarUrl = '';
    stopBrowserTimelineTimer();
    cancelPendingBrowserSeek();
    notifyBrowserBarChange();
    if (getBrowserState().video_flipped) void setBrowserVideoFlip(false).catch(() => {});
    void pauseBrowserMedia();
    syncIdleOrBrowserBar();
    audioSignal.refresh();
  }

  /** setMeta(): a native item takes the bar back from the Browser. */
  function releaseBrowserBar() {
    browserBarOwned = false;
    browserBarUrl = '';
    lastBrowserArtUrl = '';
    stopBrowserTimelineTimer();
    cancelPendingBrowserSeek();
  }

  function ownsBrowserBar() {
    return browserBarOwned;
  }

  /** Follow the Browser tab's state: two-way volume, EQ, and who leads the bar. */
  function bindBrowserState() {
    lastBrowserPageVolSeq = Number(getBrowserState()?.page_volume_seq) || 0;
    subscribeBrowserState((next, previous) => {
      let adoptedPageVolume = false;
      const nextVolSeq = Number(next.page_volume_seq) || 0;
      if (nextVolSeq === 0 && lastBrowserPageVolSeq > 0) {
        lastBrowserPageVolSeq = 0;
      } else if (nextVolSeq > lastBrowserPageVolSeq) {
        lastBrowserPageVolSeq = nextVolSeq;
        if (typeof next.volume === 'number' && Number.isFinite(next.volume)) {
          adoptBrowserVolume(next.volume);
          adoptedPageVolume = true;
        }
      }
      if (next.ready && !previous?.ready) {
        syncBrowserEq(getEffectiveEq(loadEqState(), '', false));
        if (!adoptedPageVolume) syncBrowserVolume(clampVolume(elements.vol?.value));
      }
      const wasAudible = Boolean(previous?.playing_audio && !previous?.muted);
      const nowAudible = Boolean(next.playing_audio && !next.muted);
      if (!next.playing_audio) browserStoppedNeedsEdge = false;
      const nowMs = Date.now();
      const canClaim = nowMs >= nativeAudioFocusUntil && nowMs >= browserStopGraceUntil && !browserStoppedNeedsEdge;
      if (nowAudible && !wasAudible && canClaim) {
        if (shared.currentItem) stop();
        browserBarOwned = true;
        browserBarUrl = next.url || '';
      } else if (nowAudible && !shared.currentItem && canClaim) {
        browserBarOwned = true;
        browserBarUrl = next.url || '';
      } else if (browserBarOwned && !next.playing_audio) {
        if (!next.url || (browserBarUrl && next.url !== browserBarUrl)) {
          browserBarOwned = false;
          browserBarUrl = '';
        }
      }
      notifyBrowserBarChange();
      const metaChanged = (
        next.playing_audio !== previous?.playing_audio
        || next.muted !== previous?.muted
        || next.volume !== previous?.volume
        || next.url !== previous?.url
        || next.title !== previous?.title
        || next.media_title !== previous?.media_title
        || next.artwork !== previous?.artwork
        || next.favicon !== previous?.favicon
        || next.artist !== previous?.artist
        || next.eq_status !== previous?.eq_status
        || next.eq_reason !== previous?.eq_reason
      );
      const timelineChanged = (
        next.media_position !== previous?.media_position
        || next.video_flipped !== previous?.video_flipped
        || next.media_has_video !== previous?.media_has_video
        || next.media_duration !== previous?.media_duration
        || next.media_paused !== previous?.media_paused
        || next.media_live !== previous?.media_live
        || next.media_seekable !== previous?.media_seekable
        || next.media_rate !== previous?.media_rate
        || next.media_sample_seq !== previous?.media_sample_seq
      );
      if (metaChanged) {
        syncIdleOrBrowserBar();
        audioSignal.refresh();
      } else if (timelineChanged) {
        if (isBrowserLeadingBar()) syncBrowserTimeline?.('browser-timeline');
        syncBrowserTimelineLoop();
      }
    });
  }

  return {
    activeBarFavoriteItem, bindBrowserState, browserAudioBridge, claimAudioFocusForNative,
    isBrowserLeadingBar, ownsBrowserBar, releaseBrowserBar, stopBrowserFromBar,
    syncIdleOrBrowserBar, syncMuteButtonForBrowser, useElements,
  };
}
