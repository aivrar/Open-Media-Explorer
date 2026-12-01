"""Isolated native Edge WebView2 host for the Browser tab.

Hosts a second Microsoft.Web.WebView2.WinForms.WebView2 control inside the
existing pywebview WinForms window using its own UserDataFolder so cookies and
logins persist in the portable data folder while external sites remain strictly
isolated from the app's js_api bridge and localStorage origin.
"""
from __future__ import annotations

import base64
import json
import os
import re
import stat
import threading
import time
import urllib.parse
from pathlib import Path

from worldmedia_browser_store import (
    clean_text,
    is_blocked_ad_request,
    is_loopback_or_unspecified_host,
    normalize_web_url,
    optional_artwork_url,
)
from worldmedia_loopback import ProcessAudioLoopback


_YT_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def youtube_thumbnail_for_url(raw_url: str) -> str:
    """Return the canonical YouTube video thumbnail URL for watch/shorts/live/youtu.be links."""
    if not raw_url:
        return ""
    try:
        parsed = urllib.parse.urlsplit(raw_url)
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower().strip(".")
    vid = ""
    if host in {"youtu.be", "www.youtu.be"}:
        vid = parsed.path.strip("/").split("/")[0]
    elif host == "youtube.com" or host.endswith(".youtube.com"):
        if parsed.path.startswith("/watch"):
            qs = urllib.parse.parse_qs(parsed.query)
            vid = (qs.get("v") or [""])[0]
        elif parsed.path.startswith(("/shorts/", "/live/", "/embed/")):
            parts = [p for p in parsed.path.split("/") if p]
            if len(parts) >= 2:
                vid = parts[1]
    if _YT_VIDEO_ID.fullmatch(vid):
        return f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    return ""


_MEDIA_META_SCRIPT = r"""
(() => {
  const host = (location.hostname || '').toLowerCase();
  const meta = navigator.mediaSession && navigator.mediaSession.metadata;
  let artwork = '';
  let artist = '';
  let mediaTitle = '';
  if (meta) {
    mediaTitle = String(meta.title || '').trim();
    artist = String(meta.artist || meta.album || '').trim();
    const list = Array.isArray(meta.artwork) ? meta.artwork : [];
    let bestScore = -1;
    for (const entry of list) {
      const src = String(entry && entry.src || '').trim();
      if (!/^https?:\/\//i.test(src) || /\.svg(\?|$)/i.test(src)) continue;
      const m = String(entry.sizes || '').match(/(\d+)\s*x\s*(\d+)/i);
      const score = m ? Number(m[1]) * Number(m[2]) : 0;
      if (score >= bestScore) {
        bestScore = score;
        artwork = src;
      }
    }
  }
  // Pluto TV does not populate mediaSession; read active channel/show from DOM.
  if (host === 'pluto.tv' || host.endsWith('.pluto.tv')) {
    const cleanPluto = (s) => String(s || '')
      .replace(/Press Enter to tune to channel.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const playingRow = document.querySelector('[data-playing="true"]');
    if (playingRow) {
      const tile = playingRow.querySelector('[class*="ChannelRow_tileHeading"]');
      const showTitle = cleanPluto(tile ? tile.textContent : '');
      const favBtn = playingRow.querySelector('button[aria-label*="favorites" i]');
      const favLabel = String(favBtn?.getAttribute('aria-label') || '');
      const chMatch = favLabel.match(/(?:Add|Remove)\s+(.+?)\s+(?:to|from)\s+favorites/i);
      const linkLabel = cleanPluto(playingRow.querySelector('a[href*="/watch/live-tv/"]')?.getAttribute('aria-label') || '')
        .replace(/^Channel\s+/i, '');
      const channelName = (chMatch ? chMatch[1] : linkLabel).trim();
      if (!mediaTitle && showTitle) mediaTitle = showTitle;
      if (!artist && channelName) artist = channelName;
      if (!artwork) {
        const imgs = Array.from(playingRow.querySelectorAll('img[src]'))
          .map((i) => String(i.currentSrc || i.src || '').trim())
          .filter((s) => /^https?:\/\//i.test(s) && !/\.svg(\?|$)/i.test(s));
        artwork = imgs.find((s) => /poster|featured/i.test(s))
          || imgs.find((s) => /colorLogo/i.test(s))
          || imgs[0]
          || '';
      }
    }
    if (!mediaTitle) {
      const h1 = cleanPluto(document.querySelector('h1')?.textContent || '');
      if (h1 && !/^watch free live tv/i.test(h1) && !/^pluto tv$/i.test(h1)) {
        mediaTitle = h1;
      }
    }
    if (!artwork) {
      const imgs = Array.from(document.querySelectorAll('img[src]'))
        .map((i) => String(i.currentSrc || i.src || '').trim())
        .filter((s) => /^https?:\/\/[^/]*plutostatic\.tv\//i.test(s) && !/\.svg(\?|$)/i.test(s));
      artwork = imgs.find((s) => /poster16_9|featuredImage|standard2_3/i.test(s))
        || imgs.find((s) => /colorLogo/i.test(s))
        || '';
    }
  }
  // SomaFM /player/ renders live song/artist in its track list.
  if (host === 'somafm.com' || host.endsWith('.somafm.com')) {
    const chMatch = String(document.title || '').match(/SomaFM Player:\s*(.+)$/i);
    const channel = chMatch ? chMatch[1].trim() : '';
    const songRow = document.querySelector('#playinc .song, .songlist tr:first-child, .track-list li:first-child');
    if (songRow && !mediaTitle) {
      const txt = String(songRow.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt && txt.length > 2 && txt.length < 140) mediaTitle = txt;
    }
    if (channel && !mediaTitle) mediaTitle = channel;
    if (channel && !artist && mediaTitle !== channel) artist = channel;
  }
  if (!artwork) {
    for (const v of document.querySelectorAll('video[poster]')) {
      const p = String(v.poster || '').trim();
      if (/^https?:\/\//i.test(p) && !/\.svg(\?|$)/i.test(p)) {
        artwork = p;
        break;
      }
    }
  }
  if (!artwork) {
    const absArt = (raw) => {
      const text = String(raw || '').trim();
      if (!text) return '';
      try {
        const u = new URL(text, location.href);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        if (/\.svg(\?|$)/i.test(u.pathname)) return '';
        return u.href;
      } catch (_) { return ''; }
    };
    const pick = (sel) => {
      const el = document.querySelector(sel);
      return el ? String(el.getAttribute('content') || el.getAttribute('href') || '').trim() : '';
    };
    const cand = absArt(pick('meta[property="og:image"]') || pick('meta[name="twitter:image"]') || '');
    if (cand) artwork = cand;
  }
  const eq = window.__wmBrowserEq && typeof window.__wmBrowserEq.status === 'function'
    ? window.__wmBrowserEq.status()
    : { state: 'idle', reason: '' };
  const vol = window.__wmBrowserMedia && typeof window.__wmBrowserMedia.getVolumeState === 'function'
    ? window.__wmBrowserMedia.getVolumeState()
    : null;
  const serialize = (window.__wmBrowserMedia && typeof window.__wmBrowserMedia.stringify === 'function')
    ? window.__wmBrowserMedia.stringify
    : JSON.stringify;
  return serialize({
    url: String(location.href || ''),
    doc_title: String(document.title || ''),
    title: mediaTitle,
    artist,
    artwork,
    eq_status: eq.state || 'idle',
    eq_reason: eq.reason || '',
    volume: vol,
  });
})()
"""

_COLLECT_LINKS_SCRIPT = r"""
(() => {
  const MAX_ITEMS = 60;
  const host = (location.hostname || '').toLowerCase();
  const isYt = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';
  const isPluto = host === 'pluto.tv' || host.endsWith('.pluto.tv');
  const seen = new Set();
  const items = [];

  const clean = (s, max = 160) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const absUrl = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
      const u = new URL(text, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (_) { return ''; }
  };
  const ytIdFromUrl = (raw) => {
    try {
      const u = new URL(raw, location.href);
      const h = u.hostname.toLowerCase();
      if (h === 'youtu.be') return u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      if (h === 'youtube.com' || h.endsWith('.youtube.com')) {
        if (u.pathname.startsWith('/watch')) return u.searchParams.get('v') || '';
        const m = u.pathname.match(/^\/(shorts|live|embed)\/([A-Za-z0-9_-]{11})/);
        if (m) return m[2];
      }
    } catch (_) {}
    return '';
  };
  const pickImg = (root) => {
    if (!root) return '';
    for (const img of root.querySelectorAll('img')) {
      const src = absUrl(img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '');
      if (src && !/\.svg(\?|$)/i.test(src) && !src.includes('data:')) return src;
    }
    for (const el of root.querySelectorAll('[style*="background-image"]')) {
      const m = String(el.style.backgroundImage || '').match(/url\(["']?(https?:\/\/[^"')]+)["']?\)/i);
      if (m && !/\.svg(\?|$)/i.test(m[1])) return m[1];
    }
    return '';
  };
  const push = (entry) => {
    if (items.length >= MAX_ITEMS) return;
    const url = absUrl(entry.url);
    if (!url || seen.has(url)) return;
    const title = clean(entry.title);
    if (!title || title.length < 2) return;
    seen.add(url);
    items.push({
      url,
      title,
      artwork: absUrl(entry.artwork || ''),
      channel: clean(entry.channel || '', 80),
      duration: clean(entry.duration || '', 24),
      kind: entry.kind || 'video',
    });
  };

  if (isYt) {
    const curVid = ytIdFromUrl(location.href);
    if (curVid) {
      const curTitle = clean((document.querySelector('h1.ytd-watch-metadata, #title h1')?.textContent || document.title || '').replace(/\s*-\s*YouTube$/i, ''));
      const curChan = clean(document.querySelector('ytd-video-owner-renderer #channel-name a, #owner #channel-name a')?.textContent || '');
      push({
        url: `https://www.youtube.com/watch?v=${curVid}`,
        title: curTitle || document.title,
        artwork: `https://i.ytimg.com/vi/${curVid}/hqdefault.jpg`,
        channel: curChan || 'Current video',
        kind: 'video',
      });
    }
    const cardSel = [
      'ytd-playlist-video-renderer',
      'ytd-playlist-panel-video-renderer',
      'ytd-compact-video-renderer',
      'ytd-video-renderer',
      'ytd-rich-item-renderer',
      'ytd-grid-video-renderer',
      'yt-lockup-view-model',
    ].join(', ');
    for (const card of document.querySelectorAll(cardSel)) {
      if (items.length >= MAX_ITEMS) break;
      const link = card.querySelector('a[href*="/watch?v="], a[href*="/shorts/"], a[href*="/live/"]');
      if (!link) continue;
      const vid = ytIdFromUrl(link.href);
      if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
      const titleEl = card.querySelector('#video-title, a#video-title, h3 a, .yt-lockup-metadata-view-model__title')
        || card.querySelector('[aria-label]');
      const title = clean(
        titleEl?.textContent
        || titleEl?.getAttribute?.('aria-label')
        || link.getAttribute('title')
        || link.textContent
        || ''
      );
      const chanEl = card.querySelector('#channel-name a, #text.ytd-channel-name, .ytd-channel-name a, .yt-content-metadata-view-model__metadata-text');
      const durEl = card.querySelector('ytd-thumbnail-overlay-time-status-renderer, .badge-shape-wiz__text, badge-shape .yt-badge-shape__text');
      push({
        url: `https://www.youtube.com/watch?v=${vid}`,
        title,
        artwork: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        channel: chanEl?.textContent || '',
        duration: durEl?.textContent || '',
        kind: 'video',
      });
    }
  }

  if (isPluto) {
    const cleanPluto = (s) => clean(String(s || '').replace(/Press Enter to tune to channel.*$/i, ''));
    for (const row of document.querySelectorAll('[class*="ChannelRow_row"]')) {
      if (items.length >= MAX_ITEMS) break;
      const link = row.querySelector('a[href*="/watch/live-tv/"]');
      if (!link) continue;
      const href = absUrl(link.getAttribute('href') || link.href);
      if (!href || !/\/watch\/live-tv\/[^/]+/i.test(href)) continue;
      const chName = cleanPluto((link.getAttribute('aria-label') || '').replace(/^Channel\s+/i, ''));
      const showTitle = cleanPluto(row.querySelector('[class*="ChannelRow_tileHeading"]')?.textContent || '');
      const imgs = Array.from(row.querySelectorAll('img[src]'))
        .map((i) => absUrl(i.currentSrc || i.getAttribute('src') || ''))
        .filter((s) => s && !/\.svg(\?|$)/i.test(s));
      const art = imgs.find((s) => /poster16_9|featured/i.test(s))
        || imgs.find((s) => /colorLogo/i.test(s))
        || imgs[0]
        || '';
      push({
        url: href,
        title: chName || showTitle,
        artwork: art,
        channel: showTitle && chName ? showTitle : 'Pluto TV',
        kind: 'video',
      });
    }
    for (const a of document.querySelectorAll('a[href*="/on-demand/"], a[href*="/movies/"], a[href*="/series/"]')) {
      if (items.length >= MAX_ITEMS) break;
      const href = absUrl(a.getAttribute('href') || a.href);
      if (!href) continue;
      const img = a.querySelector('img[src]') || a.closest('article, li, [class*="card" i], [class*="Card" i]')?.querySelector('img[src]');
      const art = absUrl(img?.currentSrc || img?.getAttribute('src') || '');
      if (!art || /\.svg(\?|$)/i.test(art)) continue;
      const title = cleanPluto(img?.alt || a.getAttribute('aria-label') || a.textContent || '');
      if (!title || /^(live tv|movies|shows|featured|all|search)$/i.test(title)) continue;
      push({ url: href, title, artwork: art, channel: 'Pluto TV', kind: 'video' });
    }
  }

  if (items.length < 3) {
    // SoundCloud, Bandcamp, Mixcloud, Twitch, and general media cards.
    const selectors = [
      'article',
      '.soundList__item',
      '.playableTile',
      '.music-grid-item',
      '.track_row_view',
      '[data-a-target="preview-card-image-link"]',
      'li',
      'a[href]',
    ];
    for (const sel of selectors) {
      if (items.length >= MAX_ITEMS) break;
      for (const node of document.querySelectorAll(sel)) {
        if (items.length >= MAX_ITEMS) break;
        const link = node.tagName === 'A' ? node : node.querySelector('a[href]');
        if (!link) continue;
        const rawHref = typeof link.href === 'string' ? link.href : (link.getAttribute('href') || '');
        const href = absUrl(rawHref);
        if (!href || href === location.href || href.startsWith(location.href + '#')) continue;
        const img = pickImg(node);
        const title = clean(
          link.getAttribute('title')
          || node.querySelector('h1, h2, h3, h4, .title, .soundTitle__title')?.textContent
          || link.textContent
          || ''
        );
        if (!title || title.length < 3) continue;
        if (!img && !/\.(mp3|aac|m3u8|ogg|flac|mp4|webm)(\?|$)|\/(watch|track|tracks|album|video|videos|playlist|sets|shows)\//i.test(href)) {
          continue;
        }
        const kind = /(soundcloud|bandcamp|mixcloud|somafm|radioparadise)/i.test(href) ? 'audio' : 'video';
        push({ url: href, title, artwork: img, channel: host.replace(/^www\./, ''), kind });
      }
    }
  }

  return JSON.stringify({
    page: {
      url: location.href || '',
      title: clean((document.title || '').replace(/\s*-\s*YouTube$/i, '')),
    },
    items,
  });
})()
"""

_INSPECT_PAGE_SCRIPT = r"""
(() => {
  const absUrl = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return '';
    try {
      const u = new URL(text, location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.href;
    } catch (_) { return ''; }
  };
  const firstMeta = (sel) => {
    const el = document.querySelector(sel);
    return el ? absUrl(el.getAttribute('content') || el.getAttribute('href') || '') : '';
  };
  const artwork = firstMeta('meta[property="og:image"]')
    || firstMeta('meta[name="twitter:image"]')
    || firstMeta('link[rel="apple-touch-icon"]')
    || firstMeta('link[rel~="icon"]')
    || '';
  const streamExt = /\.(mp3|aac|m4a|ogg|opus|flac|wav|m3u8|pls|mp4|webm|ts)(\?|$)/i;
  const seen = new Set();
  const streams = [];
  const pushUrl = (raw, kind) => {
    const resolved = absUrl(raw);
    if (!resolved || seen.has(resolved)) return;
    seen.add(resolved);
    streams.push({ url: resolved, kind });
  };
  for (const el of document.querySelectorAll('audio, video')) {
    const kind = el.tagName === 'VIDEO' ? 'video' : 'audio';
    pushUrl(el.currentSrc, kind);
    pushUrl(el.getAttribute('src'), kind);
    for (const src of el.querySelectorAll('source')) {
      pushUrl(src.getAttribute('src'), kind);
    }
  }
  for (const a of document.querySelectorAll('a[href]')) {
    if (streams.length >= 8) break;
    const rawHref = typeof a.href === 'string' ? a.href : (a.getAttribute('href') || '');
    const href = absUrl(rawHref);
    if (href && streamExt.test(href)) {
      const kind = /\.(mp4|webm|m3u8)(\?|$)/i.test(href) ? 'video' : 'audio';
      pushUrl(href, kind);
    }
  }
  return JSON.stringify({
    url: location.href || '',
    title: document.title || '',
    artwork,
    streams: streams.slice(0, 8),
  });
})()
"""

_PAUSE_MEDIA_SCRIPT = r"""
(() => {
  if (window.__wmBrowserMedia && typeof window.__wmBrowserMedia.pauseAll === 'function') {
    return window.__wmBrowserMedia.pauseAll();
  }
  let paused = 0;
  const seen = new Set();
  const walk = (root) => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    try {
      for (const el of root.querySelectorAll('video, audio')) {
        try {
          if (!el.paused) {
            el.pause();
            paused += 1;
          }
        } catch (_) {}
      }
      for (const host of root.querySelectorAll('*')) {
        if (host.shadowRoot) walk(host.shadowRoot);
      }
      for (const frame of root.querySelectorAll('iframe')) {
        try {
          if (frame.contentDocument) walk(frame.contentDocument);
        } catch (_) {}
      }
    } catch (_) {}
  };
  walk(document);
  return paused;
})()
"""

_RESUME_MEDIA_SCRIPT = r"""
(() => {
  if (window.__wmBrowserMedia && typeof window.__wmBrowserMedia.resumeLast === 'function') {
    return window.__wmBrowserMedia.resumeLast();
  }
  const seen = new Set();
  const candidates = [];
  const walk = (root) => {
    if (!root || seen.has(root)) return;
    seen.add(root);
    try {
      for (const el of root.querySelectorAll('video, audio')) {
        const src = String(el.currentSrc || el.getAttribute('src') || '').trim();
        if (!src || src.startsWith('data:') || /silence|blank|empty/i.test(src)) continue;
        candidates.push(el);
      }
      for (const host of root.querySelectorAll('*')) {
        if (host.shadowRoot) walk(host.shadowRoot);
      }
    } catch (_) {}
  };
  walk(document);
  const target = candidates.find((el) => el.paused && el.readyState >= 1) || candidates[0];
  if (target) {
    try {
      target.play().catch(() => {});
      return 1;
    } catch (_) {}
  }
  return 0;
})()
"""

_BROWSER_EQ_SCRIPT = r"""
(() => {
  if (window.__wmBrowserEq) return;
  const jsonStringify = JSON.stringify;
  const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const TYPES = [
    'lowshelf', 'peaking', 'peaking', 'peaking', 'peaking',
    'peaking', 'peaking', 'peaking', 'peaking', 'highshelf',
  ];
  const DEFAULT_Q = [1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2, 1];

  let curve = { preamp: 0, bands: Array(10).fill(0), q: [...DEFAULT_Q], bypassed: true };
  let ctx = null;
  let preamp = null;
  let filters = [];
  const hooked = new WeakMap();
  const sourceEntries = new Set(); // { elRef, node, bypassed }
  const pendingEme = new WeakSet();
  let pageUsesEme = false;
  const isDrmPlatform = /(^|\.)(tubitv\.com|pluto\.tv|netflix\.com|hulu\.com|disneyplus\.com|max\.com|peacocktv\.com|primevideo\.com|paramountplus\.com)$/i.test(location.hostname || '');

  // Track EME/DRM capability early so recycled blob: <video> elements on DRM platforms
  // (which play clear pre-rolls before calling setMediaKeys) are never hooked into Web Audio.
  try {
    if (navigator.requestMediaKeySystemAccess) {
      const origReqEme = navigator.requestMediaKeySystemAccess.bind(navigator);
      navigator.requestMediaKeySystemAccess = function wmReqEme(...args) {
        pageUsesEme = true;
        return origReqEme(...args);
      };
    }
  } catch (_) {}
  try {
    const origSetMediaKeys = HTMLMediaElement.prototype.setMediaKeys;
    if (typeof origSetMediaKeys === 'function') {
      HTMLMediaElement.prototype.setMediaKeys = function wmSetMediaKeys(keys) {
        if (keys) {
          pageUsesEme = true;
          pendingEme.add(this);
        }
        return origSetMediaKeys.call(this, keys);
      };
    }
  } catch (_) {}
  window.addEventListener('encrypted', (event) => {
    pageUsesEme = true;
    if (event?.target) pendingEme.add(event.target);
  }, true);

  // SomaFM Icecast servers send Access-Control-Allow-Origin: *, so enabling
  // crossOrigin='anonymous' on somafm.com <audio> before load unlocks full 10-band EQ,
  // and widening .container fixes SomaFM's narrow 525px popup layout on desktop.
  const isSomaFm = /(^|\.)somafm\.com$/i.test(location.hostname || '');
  if (isSomaFm) {
    const ensureSomaLayout = () => {
      if (document.getElementById('wm-soma-desktop-fix')) return;
      const parent = document.head || document.documentElement;
      if (!parent) return;
      const style = document.createElement('style');
      style.id = 'wm-soma-desktop-fix';
      style.textContent = [
        'body { min-height: 100vh; }',
        '.container { max-width: min(1080px, 96vw) !important; width: 96% !important; margin-inline: auto !important; }',
      ].join('\n');
      parent.appendChild(style);
    };
    const ensureSomaCors = (el) => {
      if (!el || el.tagName !== 'AUDIO' || el.crossOrigin) return;
      // Only set crossOrigin before the element begins loading a network stream.
      if (el.readyState > 0 || el.currentSrc) return;
      try { el.crossOrigin = 'anonymous'; } catch (_) {}
    };
    try {
      const origCreate = document.createElement.bind(document);
      document.createElement = function wmCreateEl(tag, opts) {
        const el = origCreate(tag, opts);
        if (String(tag || '').toLowerCase() === 'audio') ensureSomaCors(el);
        return el;
      };
    } catch (_) {}
    try {
      const OrigAudio = window.Audio;
      if (typeof OrigAudio === 'function') {
        window.Audio = function wmSomaAudio(src) {
          const el = new OrigAudio();
          ensureSomaCors(el);
          if (src !== undefined) el.src = src;
          return el;
        };
        window.Audio.prototype = OrigAudio.prototype;
      }
    } catch (_) {}
    try {
      const origLoad = HTMLMediaElement.prototype.load;
      if (typeof origLoad === 'function') {
        HTMLMediaElement.prototype.load = function wmSomaLoad(...args) {
          ensureSomaCors(this);
          return origLoad.apply(this, args);
        };
      }
    } catch (_) {}
    const mo = new MutationObserver(() => {
      ensureSomaLayout();
      for (const a of document.querySelectorAll('audio')) ensureSomaCors(a);
    });
    const startObs = () => {
      ensureSomaLayout();
      for (const a of document.querySelectorAll('audio')) ensureSomaCors(a);
      if (document.documentElement) mo.observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObs, { once: true });
    } else {
      startObs();
    }
  }

  // Track all HTMLMediaElements (including detached new Audio() instances)
  // so bottom-bar Pause/Play/Stop and two-way Volume/Mute work across every site.
  const trackedRefs = new Set();
  const trackedWeak = new WeakSet();
  const volAppliedWeak = new WeakSet();
  const handledVolEvents = new WeakSet();
  let lastActiveRef = null;
  let lastPausedRef = null;
  let appVolPct = null;
  let appMuted = null;
  let applyingUntil = 0;
  let lastAppliedAt = 0;
  let lastUserInputAt = 0;
  let lastEnforcedAt = 0;
  let lastAppliedHref = '';
  let pageVolSeq = 0;
  let pageVolPct = null;
  let pageMuted = null;

  const isYouTubeHost = /(^|\.)(youtube\.com|youtu\.be)$/i.test(location.hostname || '');

  function clampPct(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(100, Math.round(num)));
  }

  function getYouTubePlayer() {
    if (!isYouTubeHost) return null;
    for (const sel of ['#movie_player', '#shorts-player', '.html5-video-player']) {
      try {
        const el = document.querySelector(sel);
        if (el && typeof el.getVolume === 'function' && typeof el.setVolume === 'function') {
          return el;
        }
      } catch (_) {}
    }
    return null;
  }

  function isInsideYouTubePlayer(el, ytPlayer) {
    if (!el || !ytPlayer || typeof ytPlayer.contains !== 'function') return false;
    try { return ytPlayer.contains(el); } catch (_) { return false; }
  }

  function isPrimerSrc(el) {
    const src = String(el?.currentSrc || el?.getAttribute?.('src') || (el?.tagName === 'AUDIO' ? el?.src : '') || '').trim();
    if (!src || src.startsWith('data:')) return true;
    if (/1-second-of-silence|silence\.mp3|silent\.mp3|blank\.mp3/i.test(src)) return true;
    if (Number.isFinite(el?.duration) && el.duration > 0 && el.duration < 2.5) return true;
    return false;
  }

  function readElementVolume(el) {
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer && (!el || isInsideYouTubePlayer(el, ytPlayer))) {
      try {
        const vol = clampPct(ytPlayer.getVolume());
        const muted = typeof ytPlayer.isMuted === 'function'
          ? Boolean(ytPlayer.isMuted())
          : Boolean(el?.muted);
        if (vol !== null) return { volume: vol, muted };
      } catch (_) {}
    }
    if (!el) return null;
    const vol = clampPct(Number(el.volume) * 100);
    if (vol === null) return null;
    return { volume: vol, muted: Boolean(el.muted) };
  }

  function applyAppVolumeToElement(el) {
    if (appVolPct === null && appMuted === null) return;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer && (!el || isInsideYouTubePlayer(el, ytPlayer))) {
      try {
        if (appVolPct !== null) {
          const curVol = clampPct(ytPlayer.getVolume());
          const wasMuted = typeof ytPlayer.isMuted === 'function' ? Boolean(ytPlayer.isMuted()) : false;
          if (curVol !== appVolPct) ytPlayer.setVolume(appVolPct);
          if (appMuted === true && typeof ytPlayer.mute === 'function') {
            ytPlayer.mute();
          } else if (appMuted === false && typeof ytPlayer.unMute === 'function' && wasMuted) {
            ytPlayer.unMute();
          } else if (appMuted === null && wasMuted && typeof ytPlayer.mute === 'function') {
            // Preserve mute state if ytPlayer.setVolume() auto-unmuted while muted.
            ytPlayer.mute();
          }
        } else if (appMuted === true && typeof ytPlayer.mute === 'function') {
          ytPlayer.mute();
        } else if (appMuted === false && typeof ytPlayer.unMute === 'function') {
          ytPlayer.unMute();
        }
        if (el) volAppliedWeak.add(el);
        lastAppliedHref = String(location.href || '');
        return;
      } catch (_) {}
    }
    if (!el || isPrimerSrc(el)) return;
    try {
      if (appVolPct !== null) {
        const targetVol = appVolPct / 100;
        if (Math.abs(Number(el.volume) - targetVol) > 0.005) el.volume = targetVol;
      }
      if (appMuted !== null && Boolean(el.muted) !== appMuted) {
        el.muted = appMuted;
      }
      volAppliedWeak.add(el);
      lastAppliedHref = String(location.href || '');
    } catch (_) {}
  }

  function onVolumeChange(event) {
    if (!event || handledVolEvents.has(event)) return;
    handledVolEvents.add(event);
    const target = event.target;
    if (!target || (target.tagName !== 'VIDEO' && target.tagName !== 'AUDIO')) return;
    if (isPrimerSrc(target)) return;
    const now = Date.now();
    const hasTrustedPostApplyGesture = lastUserInputAt > lastAppliedAt && (now - lastUserInputAt) <= 1200;
    if (now <= applyingUntil && !hasTrustedPostApplyGesture) return;
    const snap = readElementVolume(target);
    if (!snap || snap.volume === null) return;
    const isUserGesture = (now - lastUserInputAt) <= 1200;
    if (isUserGesture) {
      const refVol = pageVolPct !== null ? pageVolPct : appVolPct;
      const volChanged = refVol === null || snap.volume !== refVol;
      const refMuted = pageMuted !== null ? pageMuted : appMuted;
      const muteChanged = refMuted !== null ? (snap.muted !== refMuted) : (snap.muted === true);
      if (volChanged || muteChanged) {
        appVolPct = snap.volume;
        pageVolPct = snap.volume;
        appMuted = snap.muted;
        pageMuted = snap.muted;
        pageVolSeq += 1;
        volAppliedWeak.add(target);
        lastAppliedHref = String(location.href || '');
      }
      return;
    }
    // No recent user input in the page: prevent site startup cookies/ads from hijacking app volume.
    if (appVolPct !== null && Math.abs(snap.volume - appVolPct) >= 2 && (now - lastEnforcedAt) > 200) {
      lastEnforcedAt = now;
      applyAppVolumeToElement(target);
    }
  }

  function trackElement(el) {
    if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return;
    if (!trackedWeak.has(el)) {
      trackedWeak.add(el);
      if (typeof WeakRef === 'function') trackedRefs.add(new WeakRef(el));
      try { el.addEventListener('volumechange', onVolumeChange); } catch (_) {}
    }
    if (!isPrimerSrc(el) && typeof WeakRef === 'function') {
      lastActiveRef = new WeakRef(el);
      if (!el.paused) lastPausedRef = null;
    }
  }

  function setVolume(pct) {
    const level = clampPct(pct);
    if (level === null) return getVolumeState();
    appVolPct = level;
    pageVolPct = level;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer) {
      try {
        const wasMuted = typeof ytPlayer.isMuted === 'function' ? Boolean(ytPlayer.isMuted()) : false;
        ytPlayer.setVolume(level);
        if ((appMuted === true || (appMuted === null && wasMuted)) && typeof ytPlayer.mute === 'function') {
          ytPlayer.mute();
        }
      } catch (_) {}
    }
    const targetVol = level / 100;
    for (const el of collectAllMedia()) {
      if (ytPlayer && isInsideYouTubePlayer(el, ytPlayer)) {
        volAppliedWeak.add(el);
        continue;
      }
      if (isPrimerSrc(el)) continue;
      try {
        if (Math.abs(Number(el.volume) - targetVol) > 0.005) el.volume = targetVol;
        volAppliedWeak.add(el);
      } catch (_) {}
    }
    lastAppliedHref = String(location.href || '');
    return getVolumeState();
  }

  function setMuted(muted) {
    const want = Boolean(muted);
    appMuted = want;
    pageMuted = want;
    lastAppliedAt = Date.now();
    applyingUntil = lastAppliedAt + 450;
    const ytPlayer = getYouTubePlayer();
    if (ytPlayer) {
      try {
        if (want && typeof ytPlayer.mute === 'function') ytPlayer.mute();
        else if (!want && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch (_) {}
    }
    for (const el of collectAllMedia()) {
      if (ytPlayer && isInsideYouTubePlayer(el, ytPlayer)) continue;
      if (isPrimerSrc(el)) continue;
      try { el.muted = want; } catch (_) {}
    }
    return getVolumeState();
  }

  function getVolumeState() {
    return { seq: pageVolSeq, volume: pageVolPct, muted: pageMuted };
  }

  function getVolumeStateJson() {
    return jsonStringify(getVolumeState());
  }

  function collectAllMedia() {
    const out = new Set();
    for (const ref of Array.from(trackedRefs)) {
      const el = ref.deref();
      if (!el) trackedRefs.delete(ref);
      else out.add(el);
    }
    const seen = new Set();
    const walk = (root) => {
      if (!root || seen.has(root)) return;
      seen.add(root);
      try {
        for (const el of root.querySelectorAll('video, audio')) out.add(el);
        for (const host of root.querySelectorAll('*')) {
          if (host.shadowRoot) walk(host.shadowRoot);
        }
        for (const frame of root.querySelectorAll('iframe')) {
          try {
            if (frame.contentDocument) walk(frame.contentDocument);
          } catch (_) {}
        }
      } catch (_) {}
    };
    walk(document);
    return Array.from(out);
  }

  try {
    const origPlay = HTMLMediaElement.prototype.play;
    if (typeof origPlay === 'function') {
      HTMLMediaElement.prototype.play = function wmTrackedPlay(...args) {
        try {
          trackElement(this);
          const href = String(location.href || '');
          if (appVolPct !== null && (!volAppliedWeak.has(this) || (lastAppliedHref && href !== lastAppliedHref))) {
            applyAppVolumeToElement(this);
          }
          // Defer hooking blob: <video> until 'playing' so async setMediaKeys() (DRM/EME) runs first.
          const src = String(this.currentSrc || this.getAttribute?.('src') || '').trim();
          if (!(this.tagName === 'VIDEO' && src.startsWith('blob:'))) {
            hookElement(this);
          }
          if (ctx && ctx.state === 'suspended' && !isFlatBypassed(curve)) {
            ctx.resume().catch(() => {});
          }
        } catch (_) {}
        return origPlay.apply(this, args);
      };
    }
  } catch (_) {}

  function pauseAll() {
    let paused = 0;
    for (const el of collectAllMedia()) {
      try {
        if (!el.paused) {
          if (!isPrimerSrc(el) && typeof WeakRef === 'function') {
            lastPausedRef = new WeakRef(el);
            lastActiveRef = lastPausedRef;
          }
          el.pause();
          paused += 1;
        }
      } catch (_) {}
    }
    return paused;
  }

  function resumeLast() {
    const pickValid = (ref) => {
      const el = ref && typeof ref.deref === 'function' ? ref.deref() : null;
      if (!el || isPrimerSrc(el)) return null;
      return el;
    };
    const all = collectAllMedia();
    const target = pickValid(lastPausedRef)
      || pickValid(lastActiveRef)
      || all.find((el) => el.paused && !isPrimerSrc(el) && el.readyState >= 1)
      || all.find((el) => el.paused && !isPrimerSrc(el));
    if (target) {
      try {
        const res = target.play();
        if (res && typeof res.catch === 'function') res.catch(() => {});
        return 1;
      } catch (_) {}
    }
    return 0;
  }

  function isFlatBypassed(c) {
    if (!c || c.bypassed === true) return true;
    const pre = Math.abs(Number(c.preamp) || 0);
    if (pre >= 0.05) return false;
    const bands = Array.isArray(c.bands) ? c.bands : [];
    return bands.every((g) => Math.abs(Number(g) || 0) < 0.05);
  }

  function ensureGraph() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    preamp = ctx.createGain();
    filters = FREQS.map((freq, idx) => {
      const node = ctx.createBiquadFilter();
      node.type = TYPES[idx];
      node.frequency.value = freq;
      node.Q.value = DEFAULT_Q[idx];
      node.gain.value = 0;
      return node;
    });
    let prev = preamp;
    for (const node of filters) {
      prev.connect(node);
      prev = node;
    }
    prev.connect(ctx.destination);
    return ctx;
  }

  function isSafeElement(el, { fromPlaying = false } = {}) {
    if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return false;
    if (el.mediaKeys || pendingEme.has(el)) return false;
    if (el.tagName === 'VIDEO' && (isDrmPlatform || pageUsesEme)) return false;
    if (isPrimerSrc(el)) return false;
    const src = String(el.currentSrc || el.getAttribute('src') || '').trim();
    if (!src) return false;
    // Only hook MSE blob: streams or explicitly CORS-enabled media elements.
    if (src.startsWith('blob:')) {
      if (el.tagName === 'VIDEO' && !fromPlaying && el.readyState < 3) return false;
      return true;
    }
    return Boolean(el.crossOrigin);
  }

  function pruneSources() {
    for (const entry of Array.from(sourceEntries)) {
      const el = entry.elRef ? entry.elRef.deref() : null;
      if (!el) {
        try { entry.node.disconnect(); } catch (_) {}
        sourceEntries.delete(entry);
      }
    }
  }

  function routeEntry(entry, force = false) {
    if (!ctx || !preamp) return;
    const wantBypass = isFlatBypassed(curve);
    if (!force && entry.bypassed === wantBypass) return;
    try { entry.node.disconnect(); } catch (_) {}
    if (wantBypass) {
      entry.node.connect(ctx.destination);
    } else {
      entry.node.connect(preamp);
    }
    entry.bypassed = wantBypass;
  }

  function hookElement(el, opts = {}) {
    if (!el || hooked.has(el)) return;
    if (isFlatBypassed(curve)) return;
    if (!isSafeElement(el, opts)) return;
    const audioCtx = ensureGraph();
    if (!audioCtx) return;
    try {
      const srcNode = audioCtx.createMediaElementSource(el);
      const entry = {
        elRef: typeof WeakRef === 'function' ? new WeakRef(el) : null,
        node: srcNode,
        bypassed: null,
      };
      hooked.set(el, entry);
      sourceEntries.add(entry);
      routeEntry(entry, true);
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    } catch (_) {
      // Element already owned by site's own Web Audio graph or unsupported.
    }
  }

  function resumeCtxIfHooked() {
    if (ctx && ctx.state === 'suspended' && sourceEntries.size > 0) {
      ctx.resume().catch(() => {});
    }
  }

  function applyParams() {
    if (!ctx || !preamp || filters.length !== 10) return;
    pruneSources();
    const now = ctx.currentTime;
    const gain = Math.pow(10, Number(curve.preamp || 0) / 20);
    preamp.gain.setTargetAtTime(gain, now, 0.015);
    for (let i = 0; i < 10; i += 1) {
      const g = Number(curve.bands?.[i] || 0);
      const q = Number(curve.q?.[i] || DEFAULT_Q[i]);
      filters[i].gain.setTargetAtTime(g, now, 0.015);
      filters[i].Q.setTargetAtTime(q, now, 0.015);
    }
    for (const entry of sourceEntries) routeEntry(entry, false);
    resumeCtxIfHooked();
  }

  function collectLightMedia() {
    const out = new Set();
    for (const ref of Array.from(trackedRefs)) {
      const el = ref.deref();
      if (!el) trackedRefs.delete(ref);
      else out.add(el);
    }
    try {
      for (const el of document.querySelectorAll('video, audio')) out.add(el);
    } catch (_) {}
    return Array.from(out);
  }

  function status() {
    pruneSources();
    if (sourceEntries.size > 0 && ctx && ctx.state === 'suspended') {
      return { state: 'suspended', reason: 'suspended', hooked: sourceEntries.size };
    }
    if (isFlatBypassed(curve)) return { state: 'idle', reason: '', hooked: sourceEntries.size };
    if (sourceEntries.size > 0) {
      return { state: 'attached', reason: '', hooked: sourceEntries.size };
    }
    const all = collectLightMedia();
    const active = all.filter((el) => !el.paused && !el.ended && !isPrimerSrc(el));
    if (active.length === 0) return { state: 'idle', reason: '', hooked: 0 };
    const hasDrm = isDrmPlatform || pageUsesEme || active.some((el) => Boolean(el.mediaKeys || pendingEme.has(el)));
    return { state: 'direct', reason: hasDrm ? 'drm' : 'cors', hooked: 0 };
  }

  function apply(nextCurve) {
    if (!nextCurve || typeof nextCurve !== 'object') return jsonStringify(status());
    curve = {
      preamp: Number(nextCurve.preamp) || 0,
      bands: Array.from({ length: 10 }, (_, i) => Number(nextCurve.bands?.[i]) || 0),
      q: Array.from({ length: 10 }, (_, i) => Number(nextCurve.q?.[i]) || DEFAULT_Q[i]),
      bypassed: nextCurve.bypassed === true,
    };
    if (!isFlatBypassed(curve)) {
      for (const el of collectAllMedia()) hookElement(el);
    }
    applyParams();
    return jsonStringify(status());
  }

  const onMediaEvent = (event) => {
    const target = event?.target;
    if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
      trackElement(target);
      const href = String(location.href || '');
      if (appVolPct !== null && (!volAppliedWeak.has(target) || (lastAppliedHref && href !== lastAppliedHref))) {
        applyAppVolumeToElement(target);
      }
      const fromPlaying = event.type === 'playing';
      const src = String(target.currentSrc || target.getAttribute?.('src') || '').trim();
      if (fromPlaying || !(target.tagName === 'VIDEO' && src.startsWith('blob:'))) {
        hookElement(target, { fromPlaying });
      }
      resumeCtxIfHooked();
    }
  };

  const MEDIA_KEY_SET = new Set([
    'ArrowUp', 'ArrowDown', 'm', 'M', 'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute',
    ' ', 'Enter',
  ]);
  const isEditableTarget = (node) => {
    if (!node || typeof node !== 'object') return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(node.isContentEditable);
  };
  const markUserInput = (event) => {
    if (!event || !event.isTrusted) return;
    if (event.type === 'pointermove' && !(event.buttons > 0)) return;
    if (event.type === 'keydown') {
      if (isEditableTarget(event.target) || !MEDIA_KEY_SET.has(event.key)) return;
    }
    lastUserInputAt = Date.now();
  };

  window.addEventListener('play', onMediaEvent, true);
  window.addEventListener('playing', onMediaEvent, true);
  window.addEventListener('loadedmetadata', onMediaEvent, true);
  window.addEventListener('volumechange', onVolumeChange, true);
  window.addEventListener('pointerdown', markUserInput, { capture: true, passive: true });
  window.addEventListener('pointermove', markUserInput, { capture: true, passive: true });
  window.addEventListener('pointerup', markUserInput, { capture: true, passive: true });
  window.addEventListener('click', markUserInput, { capture: true, passive: true });
  window.addEventListener('keydown', markUserInput, { capture: true, passive: true });
  window.addEventListener('pointerdown', resumeCtxIfHooked, { capture: true, passive: true });
  window.addEventListener('keydown', resumeCtxIfHooked, { capture: true, passive: true });

  Object.defineProperty(window, '__wmBrowserMedia', {
    value: Object.freeze({
      pauseAll,
      resumeLast,
      setVolume,
      setMuted,
      getVolumeState,
      getVolumeStateJson,
      stringify: jsonStringify,
    }),
    configurable: false,
    enumerable: false,
    writable: false,
  });

  Object.defineProperty(window, '__wmBrowserEq', {
    value: Object.freeze({ apply, status }),
    configurable: false,
    enumerable: false,
    writable: false,
  });
})();
"""

_VOLUME_POLL_SCRIPT = r"""
(() => {
  if (!window.__wmBrowserMedia) return '';
  if (typeof window.__wmBrowserMedia.getVolumeStateJson === 'function') {
    return window.__wmBrowserMedia.getVolumeStateJson();
  }
  if (typeof window.__wmBrowserMedia.getVolumeState !== 'function') return '';
  return JSON.stringify(window.__wmBrowserMedia.getVolumeState());
})()
"""


def normalize_volume_pct(raw: object) -> int:
    """Validate and clamp a Browser volume percentage (0..100 integer)."""
    if type(raw) is bool:
        raise ValueError("Volume must be a number between 0 and 100.")
    try:
        num = float(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("Volume must be a number between 0 and 100.") from exc
    if num != num or num in (float("inf"), float("-inf")):
        raise ValueError("Volume must be a finite number between 0 and 100.")
    return max(0, min(100, int(round(num))))

_DEFAULT_EQ_Q = (1.0, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951,
                 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.4142135623730951, 1.0)


def normalize_eq_curve_payload(curve: object) -> dict:
    """Validate and clamp a 10-band EQ curve payload for Browser Web Audio injection."""
    src = curve if isinstance(curve, dict) else {}

    def clamp(val: object, lo: float, hi: float, fallback: float = 0.0) -> float:
        try:
            num = float(val)
        except (TypeError, ValueError):
            return fallback
        if num != num:  # NaN
            return fallback
        return max(lo, min(hi, num))

    raw_bands = src.get("bands") if isinstance(src.get("bands"), list) else []
    raw_q = src.get("q") if isinstance(src.get("q"), list) else []
    bands = [clamp(raw_bands[i] if i < len(raw_bands) else 0.0, -12.0, 12.0, 0.0) for i in range(10)]
    q = [clamp(raw_q[i] if i < len(raw_q) else _DEFAULT_EQ_Q[i], 0.25, 8.0, _DEFAULT_EQ_Q[i]) for i in range(10)]
    return {
        "preamp": clamp(src.get("preamp", 0.0), -12.0, 6.0, 0.0),
        "bands": bands,
        "q": q,
        "bypassed": bool(src.get("bypassed", True)),
    }


class NativeBrowserHost:
    """Manages an isolated child WebView2 control inside the main WinForms window."""

    def __init__(self, user_data_folder: Path, loopback: ProcessAudioLoopback | None = None) -> None:
        self._user_data_folder = Path(user_data_folder)
        self._loopback = loopback if loopback is not None else ProcessAudioLoopback()
        self._window = None
        self._form = None
        self._webview = None
        self._core = None
        self._sync_scheduler = None
        self._creating = False
        self._closing = False
        self._disposed = False
        self._pending_url = ""
        self._pending_bounds: tuple[float, float, float, float, float, float, bool] | None = None
        self._eq_curve = normalize_eq_curve_payload({"bypassed": True})
        self._app_volume: int | None = None
        self._vol_cmd_gen = 0
        self._last_vol_cmd_seq = 0
        self._last_page_vol_seq = 0
        self._last_vol_poll_at = 0.0
        self._vol_poll_inflight = False
        self._auto_muted = False
        self._user_muted = False
        self._mute_fallback_timer: threading.Timer | None = None
        self._mute_gen = 0
        self._meta_refresh_timer: threading.Timer | None = None
        self._meta_gen = 0
        self._lock = threading.Lock()
        self._rev = 0
        self._state = {
            "rev": 0,
            "available": False,
            "ready": False,
            "visible": False,
            "url": "",
            "title": "",
            "media_title": "",
            "artist": "",
            "artwork": "",
            "favicon": "",
            "can_go_back": False,
            "can_go_forward": False,
            "loading": False,
            "playing_audio": False,
            "muted": False,
            "volume": None,
            "page_volume_seq": 0,
            "eq_status": "idle",
            "eq_reason": "",
            "adblock": True,
            "blocked_count": 0,
            "browser_pid": 0,
            "loopback_available": self._loopback.available,
            "error": "",
        }

    @property
    def loopback(self) -> ProcessAudioLoopback:
        return self._loopback

    def bind_window(self, window) -> None:
        self._window = window
        with self._lock:
            self._state["available"] = os.name == "nt"

    def _bump_rev_locked(self) -> int:
        self._rev += 1
        self._state["rev"] = self._rev
        return self._rev

    def state(self) -> dict:
        should_poll_vol = False
        now = time.monotonic()
        with self._lock:
            snap = dict(self._state)
            if (
                self._core is not None
                and snap.get("visible")
                and snap.get("ready")
                and not self._disposed
                and not self._closing
                and not self._vol_poll_inflight
                and (now - self._last_vol_poll_at) >= 0.25
            ):
                self._vol_poll_inflight = True
                self._last_vol_poll_at = now
                should_poll_vol = True
        if should_poll_vol:
            if not self._run_on_ui(self._poll_media_volume_on_ui, wait=False):
                with self._lock:
                    self._vol_poll_inflight = False
        snap["loopback_available"] = self._loopback.available
        snap["loopback_active"] = self._loopback.active
        return snap

    def is_running(self) -> bool:
        return (self._webview is not None or self._creating) and not self._disposed

    def read_audio_pcm(self, *, since_seq: int = -1) -> bytes | None:
        if self._closing or self._disposed:
            return None
        with self._lock:
            pid = int(self._state.get("browser_pid") or 0)
            playing = bool(self._state.get("playing_audio"))
            muted = bool(self._state.get("muted"))
        if pid <= 0 or not playing or muted:
            return None
        return self._loopback.encode_binary_packet(pid=pid, since_seq=since_seq)

    def _get_form(self):
        if self._disposed or self._window is None:
            return None
        form = getattr(self._window, "native", None)
        if form is None:
            return None
        try:
            if form.IsDisposed or form.Disposing or not form.IsHandleCreated:
                return None
        except Exception:
            return None
        self._form = form
        return form

    def _run_on_ui(self, fn, *, wait: bool = False, timeout: float = 5.0):
        form = self._get_form()
        if form is None:
            return False if not wait else None
        if not wait:
            try:
                if form.InvokeRequired:
                    from System import Action

                    form.BeginInvoke(Action(fn))
                else:
                    fn()
                return True
            except Exception:
                return False

        done = threading.Event()
        box: list = [None, None]

        def wrapped():
            try:
                box[0] = fn()
            except Exception as exc:
                box[1] = exc
            finally:
                done.set()

        try:
            if form.InvokeRequired:
                from System import Action

                form.BeginInvoke(Action(wrapped))
            else:
                wrapped()
        except Exception as exc:
            box[1] = exc
            done.set()

        if not done.wait(timeout):
            raise TimeoutError("Timed out waiting for browser window.")
        if box[1] is not None:
            raise box[1]
        return box[0]

    def _ensure_control_on_ui(self) -> None:
        if self._disposed or self._closing or self._webview is not None or self._creating:
            return
        form = self._get_form()
        if form is None:
            return
        self._creating = True
        try:
            import clr
            from webview.util import interop_dll_path

            clr.AddReference("System.Windows.Forms")
            clr.AddReference("System.Drawing")
            clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.Core.dll"))
            clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.WinForms.dll"))

            from Microsoft.Web.WebView2.WinForms import CoreWebView2CreationProperties, WebView2
            from System.Drawing import Color, Point, Size
            from System.Threading.Tasks import TaskScheduler

            self._user_data_folder.mkdir(parents=True, exist_ok=True)
            control = WebView2()
            props = CoreWebView2CreationProperties()
            props.UserDataFolder = str(self._user_data_folder)
            props.set_IsInPrivateModeEnabled(False)
            props.AdditionalBrowserArguments = "--disable-features=ElasticOverscroll --autoplay-policy=no-user-gesture-required"
            control.CreationProperties = props
            control.DefaultBackgroundColor = Color.FromArgb(255, 17, 21, 27)
            control.Visible = False
            control.Location = Point(0, 0)
            control.Size = Size(1, 1)
            self._sync_scheduler = TaskScheduler.FromCurrentSynchronizationContext()
            control.CoreWebView2InitializationCompleted += self._on_ready
            form.Controls.Add(control)
            control.BringToFront()
            self._webview = control
            control.EnsureCoreWebView2Async(None)
        except Exception as exc:
            self._creating = False
            with self._lock:
                self._state["error"] = f"Browser could not start: {type(exc).__name__}"
            print(f"[browser] WebView2 init failed: {exc}", flush=True)

    def _on_ready(self, sender, args) -> None:
        self._creating = False
        if self._disposed or self._closing:
            try:
                sender.Dispose()
            except Exception:
                pass
            return
        try:
            if args is not None and not args.IsSuccess:
                raise RuntimeError("WebView2 initialization failed")
            from Microsoft.Web.WebView2.Core import CoreWebView2WebResourceContext

            core = sender.CoreWebView2
            self._core = core
            settings = core.Settings
            settings.AreDefaultContextMenusEnabled = True
            settings.AreDevToolsEnabled = False
            settings.IsStatusBarEnabled = False
            settings.AreHostObjectsAllowed = False
            settings.IsWebMessageEnabled = False
            settings.AreDefaultScriptDialogsEnabled = False
            for attr in ("IsPasswordAutosaveEnabled", "IsGeneralAutofillEnabled"):
                try:
                    setattr(settings, attr, False)
                except Exception:
                    pass

            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All)
            core.AddScriptToExecuteOnDocumentCreatedAsync(_BROWSER_EQ_SCRIPT)
            core.WebResourceRequested += self._on_web_resource_requested
            core.NavigationStarting += self._on_navigation_starting
            core.FrameNavigationStarting += self._on_frame_navigation_starting
            core.NavigationCompleted += self._on_navigation_completed
            core.SourceChanged += self._on_source_changed
            core.DocumentTitleChanged += self._on_title_changed
            core.HistoryChanged += self._on_history_changed
            core.IsDocumentPlayingAudioChanged += self._on_audio_changed
            core.IsMutedChanged += self._on_muted_changed
            core.FaviconChanged += self._on_favicon_changed
            core.NewWindowRequested += self._on_new_window_requested
            core.ProcessFailed += self._on_process_failed
            try:
                core.DownloadStarting += self._on_download_starting
            except Exception:
                pass
            try:
                core.PermissionRequested += self._on_permission_requested
            except Exception:
                pass
            try:
                core.LaunchingExternalUriScheme += self._on_launching_external_uri
            except Exception:
                pass

            pid = int(core.BrowserProcessId)
            self._loopback.set_target_pid(pid)
            with self._lock:
                self._state["ready"] = True
                self._state["browser_pid"] = pid
                self._state["error"] = ""
                muted = bool(self._state["muted"])
                self._bump_rev_locked()
            if muted:
                core.IsMuted = True
            if self._pending_bounds is not None:
                self._apply_bounds_on_ui(*self._pending_bounds)
            if self._pending_url:
                target = self._pending_url
                self._pending_url = ""
                core.Navigate(target)
        except Exception as exc:
            with self._lock:
                self._state["error"] = f"Browser setup failed: {type(exc).__name__}"
            print(f"[browser] CoreWebView2 ready error: {exc}", flush=True)

    @staticmethod
    def _is_blocked_local_uri(uri: str) -> bool:
        if not uri:
            return False
        text = str(uri).strip()
        if "\\" in text:
            return True
        if text.lower().startswith("blob:"):
            text = text[5:]
        try:
            parsed = urllib.parse.urlsplit(text)
        except ValueError:
            return True
        if parsed.scheme.lower() not in {"http", "https", "ws", "wss"}:
            return False
        return is_loopback_or_unspecified_host(parsed.hostname or "")

    @staticmethod
    def _on_download_starting(_sender, args) -> None:
        try:
            args.Cancel = True
            args.Handled = True
        except Exception:
            pass

    @staticmethod
    def _on_permission_requested(_sender, args) -> None:
        try:
            from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState

            args.State = CoreWebView2PermissionState.Deny
        except Exception:
            pass

    @staticmethod
    def _on_launching_external_uri(_sender, args) -> None:
        try:
            args.Cancel = True
        except Exception:
            pass

    def _on_web_resource_requested(self, sender, args) -> None:
        try:
            req_uri = str(args.Request.Uri or "")
            if self._is_blocked_local_uri(req_uri):
                args.Response = sender.Environment.CreateWebResourceResponse(None, 403, "Forbidden", "")
                return
            with self._lock:
                adblock = bool(self._state["adblock"])
                page_url = str(self._state["url"])
            if not adblock:
                return
            if is_blocked_ad_request(req_uri, page_url):
                args.Response = sender.Environment.CreateWebResourceResponse(None, 204, "Blocked", "")
                with self._lock:
                    self._state["blocked_count"] = int(self._state["blocked_count"]) + 1
        except Exception:
            pass

    def _on_navigation_starting(self, _sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            lower = uri.lower()
            if uri and not (lower.startswith("http://") or lower.startswith("https://") or lower == "about:blank"):
                args.Cancel = True
                return
            if self._is_blocked_local_uri(uri):
                args.Cancel = True
                return
            with self._lock:
                self._state["loading"] = True
                self._state["blocked_count"] = 0
                if uri and uri != "about:blank":
                    self._state["url"] = uri
        except Exception:
            pass

    def _on_frame_navigation_starting(self, _sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            lower = uri.lower()
            allowed_subframe = (
                not uri
                or lower.startswith("http://")
                or lower.startswith("https://")
                or lower.startswith("blob:")
                or lower in {"about:blank", "about:srcdoc"}
            )
            if not allowed_subframe or self._is_blocked_local_uri(uri):
                args.Cancel = True
        except Exception:
            pass

    def _cancel_meta_refresh(self) -> None:
        with self._lock:
            self._meta_gen += 1
            timer = self._meta_refresh_timer
            self._meta_refresh_timer = None
        if timer is not None:
            try:
                timer.cancel()
            except Exception:
                pass

    def _schedule_meta_refresh(self) -> None:
        with self._lock:
            self._meta_gen += 1
            gen = self._meta_gen
            prev = self._meta_refresh_timer
            self._meta_refresh_timer = None
            if self._disposed or self._closing or not self._state.get("playing_audio"):
                timer = None
            else:
                def tick() -> None:
                    with self._lock:
                        if self._meta_gen != gen or self._disposed or self._closing or not self._state.get("playing_audio"):
                            return
                        self._meta_refresh_timer = None
                    self._run_on_ui(self._refresh_media_meta_on_ui, wait=False)
                    self._schedule_meta_refresh()

                timer = threading.Timer(2.5, tick)
                timer.daemon = True
                self._meta_refresh_timer = timer
        if prev is not None:
            try:
                prev.cancel()
            except Exception:
                pass
        if timer is not None:
            timer.start()

    def _sync_core_source_on_ui(self, core) -> bool:
        """Sync URL, title, and YouTube thumbnail from CoreWebView2 when SPA routes change."""
        if core is None:
            return False
        try:
            src = str(core.Source or "")
        except Exception:
            src = ""
        try:
            doc_title = clean_text(core.DocumentTitle)
        except Exception:
            doc_title = ""
        changed = False
        yt_art = youtube_thumbnail_for_url(src) if src else ""
        with self._lock:
            prev_url = str(self._state.get("url") or "")
            if src and src != prev_url and src.lower().startswith(("http://", "https://")):
                self._state["url"] = src
                self._state["artwork"] = yt_art
                self._state["artist"] = ""
                self._state["media_title"] = ""
                changed = True
            elif yt_art and self._state.get("artwork") != yt_art:
                self._state["artwork"] = yt_art
            if doc_title:
                self._state["title"] = doc_title
            try:
                self._state["can_go_back"] = bool(core.CanGoBack)
                self._state["can_go_forward"] = bool(core.CanGoForward)
            except Exception:
                pass
            if changed or doc_title:
                self._bump_rev_locked()
        return changed

    def _apply_page_volume_report(self, vol_info: object, cmd_gen: int) -> None:
        if not isinstance(vol_info, dict):
            return
        try:
            seq = int(vol_info.get("seq") or 0)
        except (TypeError, ValueError):
            return
        if seq <= 0:
            return
        raw_vol = vol_info.get("volume")
        vol_pct: int | None = None
        if raw_vol is not None and type(raw_vol) is not bool:
            try:
                vol_pct = normalize_volume_pct(raw_vol)
            except ValueError:
                vol_pct = None
        raw_muted = vol_info.get("muted")
        muted_val = raw_muted if isinstance(raw_muted, bool) else None
        sync_core_mute: bool | None = None
        with self._lock:
            if cmd_gen != self._vol_cmd_gen or seq <= self._last_page_vol_seq:
                return
            self._last_page_vol_seq = seq
            changed = False
            if vol_pct is not None:
                self._app_volume = vol_pct
                self._state["volume"] = vol_pct
                changed = True
            if muted_val is not None and muted_val != bool(self._state.get("muted")):
                # Never let a page report unmute a tab that the app auto-muted or user muted from the app bar.
                if muted_val is False and (self._auto_muted or self._user_muted):
                    pass
                else:
                    self._auto_muted = False
                    self._state["muted"] = muted_val
                    sync_core_mute = muted_val
                    changed = True
            if changed:
                self._state["page_volume_seq"] = int(self._state.get("page_volume_seq") or 0) + 1
                self._bump_rev_locked()
        if sync_core_mute is not None:
            if sync_core_mute:
                self._loopback.request_stop()
            try:
                if self._core is not None:
                    self._core.IsMuted = sync_core_mute
            except Exception:
                pass

    def _poll_media_volume_on_ui(self) -> None:
        if self._core is None or self._sync_scheduler is None or self._disposed or self._closing:
            with self._lock:
                self._vol_poll_inflight = False
            return
        with self._lock:
            cmd_gen = self._vol_cmd_gen
        try:
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    self._apply_page_volume_report(info, cmd_gen)
                except Exception:
                    pass
                finally:
                    with self._lock:
                        self._vol_poll_inflight = False

            self._core.ExecuteScriptAsync(_VOLUME_POLL_SCRIPT).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            with self._lock:
                self._vol_poll_inflight = False

    def _refresh_media_meta_on_ui(self) -> None:
        if self._core is None or self._sync_scheduler is None or self._disposed or self._closing:
            return
        self._sync_core_source_on_ui(self._core)
        with self._lock:
            expected_url = str(self._state.get("url") or "")
            cmd_gen = self._vol_cmd_gen
        try:
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    if not isinstance(info, dict):
                        return
                    live_url = str(info.get("url") or "").strip()
                    if live_url and not live_url.lower().startswith(("http://", "https://")):
                        live_url = ""
                    live_doc_title = clean_text(info.get("doc_title", ""))
                    art = optional_artwork_url(info.get("artwork", ""))
                    artist = clean_text(info.get("artist", ""), 120)
                    media_title = clean_text(info.get("title", ""), 160)
                    eq_status = str(info.get("eq_status") or "idle").strip().lower()
                    if eq_status not in {"idle", "attached", "direct", "suspended"}:
                        eq_status = "idle"
                    eq_reason = str(info.get("eq_reason") or "").strip().lower()
                    if eq_reason not in {"", "drm", "cors", "suspended"}:
                        eq_reason = ""
                    with self._lock:
                        cur_url = str(self._state.get("url") or "")
                        if expected_url and cur_url != expected_url and live_url != cur_url:
                            return
                        if live_url and live_url != cur_url:
                            self._state["url"] = live_url
                            cur_url = live_url
                            self._state["artwork"] = ""
                            self._state["artist"] = ""
                            self._state["media_title"] = ""
                        if live_doc_title:
                            self._state["title"] = live_doc_title
                        self._state["eq_status"] = eq_status
                        self._state["eq_reason"] = eq_reason
                        yt_art = youtube_thumbnail_for_url(cur_url)
                        if yt_art:
                            # Prefer the canonical YouTube video thumbnail so pre-roll ads never hijack it.
                            self._state["artwork"] = yt_art
                        else:
                            self._state["artwork"] = art
                        # On YouTube, skip ad-injected mediaSession metadata when the page has a real
                        # video title that shares no words with the reported mediaSession title.
                        doc_title = self._state["title"]
                        clean_doc = re.sub(r"\s*-\s*YouTube$", "", doc_title, flags=re.IGNORECASE).strip().lower()
                        is_yt_ad_meta = False
                        if yt_art and media_title and clean_doc and clean_doc != "youtube":
                            low_media = media_title.lower()
                            if low_media not in clean_doc and clean_doc not in low_media:
                                media_words = {w for w in re.findall(r"[a-z0-9]{3,}", low_media)}
                                doc_words = {w for w in re.findall(r"[a-z0-9]{3,}", clean_doc)}
                                is_yt_ad_meta = bool(media_words and doc_words and not (media_words & doc_words))
                        if not is_yt_ad_meta:
                            self._state["artist"] = artist
                            self._state["media_title"] = media_title
                        if media_title and not doc_title:
                            self._state["title"] = media_title
                        self._bump_rev_locked()
                    self._apply_page_volume_report(info.get("volume"), cmd_gen)
                except Exception:
                    pass

            self._core.ExecuteScriptAsync(_MEDIA_META_SCRIPT).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            pass

    def _on_navigation_completed(self, sender, _args) -> None:
        try:
            src = str(sender.Source or "")
            yt_art = youtube_thumbnail_for_url(src)
            with self._lock:
                self._state["loading"] = False
                if src:
                    self._state["url"] = src
                self._state["title"] = clean_text(sender.DocumentTitle)
                if yt_art:
                    self._state["artwork"] = yt_art
                self._state["can_go_back"] = bool(sender.CanGoBack)
                self._state["can_go_forward"] = bool(sender.CanGoForward)
                self._last_page_vol_seq = 0
                self._vol_cmd_gen += 1
                curve = dict(self._eq_curve)
                app_vol = self._app_volume
                user_muted = bool(self._state.get("muted")) and not self._auto_muted
                self._bump_rev_locked()
            self._push_eq_on_ui(curve)
            if app_vol is not None:
                self._push_volume_on_ui(app_vol)
            if user_muted:
                self._push_muted_on_ui(True)
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_source_changed(self, sender, _args) -> None:
        try:
            src = str(sender.Source or "")
            yt_art = youtube_thumbnail_for_url(src)
            with self._lock:
                self._state["url"] = src
                self._state["artwork"] = yt_art
                self._state["artist"] = ""
                self._state["media_title"] = ""
                self._state["eq_status"] = "idle"
                self._state["eq_reason"] = ""
                self._state["can_go_back"] = bool(sender.CanGoBack)
                self._state["can_go_forward"] = bool(sender.CanGoForward)
                self._bump_rev_locked()
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_title_changed(self, sender, _args) -> None:
        try:
            self._sync_core_source_on_ui(sender)
            self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_history_changed(self, sender, _args) -> None:
        try:
            changed = self._sync_core_source_on_ui(sender)
            if changed:
                self._refresh_media_meta_on_ui()
        except Exception:
            pass

    def _on_audio_changed(self, sender, _args) -> None:
        try:
            playing = bool(sender.IsDocumentPlayingAudio)
            unmute = False
            with self._lock:
                was_playing = bool(self._state.get("playing_audio"))
                self._state["playing_audio"] = playing
                if playing and not was_playing and self._auto_muted:
                    self._auto_muted = False
                    self._state["muted"] = False
                    unmute = True
                self._bump_rev_locked()
            if unmute:
                try:
                    sender.IsMuted = False
                except Exception:
                    pass
            if playing:
                self._refresh_media_meta_on_ui()
                self._schedule_meta_refresh()
            else:
                self._cancel_meta_refresh()
                self._loopback.request_stop()
        except Exception:
            pass

    def _on_muted_changed(self, sender, _args) -> None:
        try:
            muted = bool(sender.IsMuted)
            with self._lock:
                self._state["muted"] = muted
            if muted:
                self._loopback.request_stop()
        except Exception:
            pass

    def _on_favicon_changed(self, sender, _args) -> None:
        try:
            uri = optional_artwork_url(sender.FaviconUri)
            with self._lock:
                self._state["favicon"] = uri
        except Exception:
            pass

    def _on_new_window_requested(self, sender, args) -> None:
        try:
            uri = str(args.Uri or "")
            user_initiated = bool(args.IsUserInitiated)
            args.Handled = True
            with self._lock:
                adblock = bool(self._state["adblock"])
            if not user_initiated and adblock:
                with self._lock:
                    self._state["blocked_count"] = int(self._state["blocked_count"]) + 1
                return
            lower = uri.lower()
            if not (lower.startswith("http://") or lower.startswith("https://")) or self._is_blocked_local_uri(uri):
                return
            # Always keep popups (including OAuth and web players) inside our hardened, isolated WebView2.
            sender.Navigate(uri)
        except Exception:
            pass

    def _on_process_failed(self, sender, args) -> None:
        kind = str(getattr(args, "ProcessFailedKind", "") or "")
        if kind and "Frame" in kind and "Browser" not in kind and "RenderProcessExited" not in kind:
            return
        self._cancel_meta_refresh()
        self._cancel_mute_fallback()
        self._loopback.request_stop()
        if "BrowserProcessExited" in kind:
            control = self._webview
            self._webview = None
            self._core = None
            self._creating = False
            self._loopback.set_target_pid(0, wait=False)
            if control is not None:
                try:
                    control.Visible = False
                    if self._form is not None and not self._form.IsDisposed:
                        self._form.Controls.Remove(control)
                    control.Dispose()
                except Exception:
                    pass
            with self._lock:
                self._last_page_vol_seq = 0
                self._vol_poll_inflight = False
                self._state["ready"] = False
                self._state["visible"] = False
                self._state["browser_pid"] = 0
                self._state["playing_audio"] = False
                self._state["loading"] = False
                self._state["page_volume_seq"] = 0
                self._state["error"] = "The browser engine restarted after an unexpected exit. Open a page to continue."
            return
        with self._lock:
            self._state["playing_audio"] = False
            self._state["loading"] = False
            self._state["error"] = "The browser tab reloaded after a page crash."
        try:
            if sender is not None:
                sender.Reload()
        except Exception:
            pass

    def _apply_bounds_on_ui(
        self,
        left: float,
        top: float,
        width: float,
        height: float,
        viewport_w: float,
        viewport_h: float,
        visible: bool,
    ) -> None:
        self._pending_bounds = (left, top, width, height, viewport_w, viewport_h, visible)
        if self._webview is None:
            if visible:
                self._ensure_control_on_ui()
            return
        form = self._get_form()
        if form is None:
            return
        from System.Drawing import Point, Size

        want_visible = bool(visible) and width >= 16 and height >= 16 and viewport_w > 0 and viewport_h > 0
        if want_visible:
            client = form.ClientSize
            sx = float(client.Width) / float(viewport_w)
            sy = float(client.Height) / float(viewport_h)
            px_x = max(0, int(round(left * sx)))
            px_y = max(0, int(round(top * sy)))
            px_w = max(1, min(int(client.Width) - px_x, int(round(width * sx))))
            px_h = max(1, min(int(client.Height) - px_y, int(round(height * sy))))
            self._webview.Location = Point(px_x, px_y)
            self._webview.Size = Size(px_w, px_h)
            self._webview.Visible = True
            self._webview.BringToFront()
        else:
            self._webview.Visible = False
        with self._lock:
            self._state["visible"] = want_visible

    def set_bounds(
        self,
        left: float,
        top: float,
        width: float,
        height: float,
        viewport_w: float,
        viewport_h: float,
        visible: bool,
    ) -> dict:
        self._run_on_ui(
            lambda: self._apply_bounds_on_ui(left, top, width, height, viewport_w, viewport_h, visible),
            wait=False,
        )
        return self.state()

    def _cancel_mute_fallback(self) -> None:
        timer = None
        with self._lock:
            self._mute_gen += 1
            timer = self._mute_fallback_timer
            self._mute_fallback_timer = None
        if timer is not None:
            try:
                timer.cancel()
            except Exception:
                pass

    def _push_eq_on_ui(self, curve: dict) -> None:
        if self._core is None:
            return
        payload = json.dumps(curve)
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserEq ? window.__wmBrowserEq.apply({payload}) : '';"
        try:
            if self._sync_scheduler is None:
                self._core.ExecuteScriptAsync(script)
                return
            from System import Action, String
            from System.Threading.Tasks import Task

            def on_done(task):
                try:
                    if task.IsFaulted or task.IsCanceled:
                        return
                    raw = task.Result
                    if not raw:
                        return
                    inner = json.loads(raw)
                    info = json.loads(inner) if isinstance(inner, str) else inner
                    if not isinstance(info, dict):
                        return
                    eq_status = str(info.get("state") or "idle").strip().lower()
                    eq_reason = str(info.get("reason") or "").strip().lower()
                    if eq_status in {"idle", "attached", "direct", "suspended"}:
                        with self._lock:
                            self._state["eq_status"] = eq_status
                            self._state["eq_reason"] = eq_reason if eq_reason in {"", "drm", "cors", "suspended"} else ""
                except Exception:
                    pass

            self._core.ExecuteScriptAsync(script).ContinueWith(
                Action[Task[String]](on_done), self._sync_scheduler
            )
        except Exception:
            pass

    def set_eq(self, curve: object) -> dict:
        normalized = normalize_eq_curve_payload(curve)
        with self._lock:
            self._eq_curve = normalized
        self._run_on_ui(lambda: self._push_eq_on_ui(dict(normalized)), wait=False)
        return self.state()

    def navigate(self, raw_url: str) -> dict:
        url = normalize_web_url(raw_url)
        self._cancel_mute_fallback()
        unmute = False
        with self._lock:
            self._state["url"] = url
            self._state["error"] = ""
            if self._auto_muted:
                self._auto_muted = False
                self._state["muted"] = False
                unmute = True
            self._bump_rev_locked()

        def go():
            if self._webview is None:
                self._pending_url = url
                self._ensure_control_on_ui()
                return
            if self._core is None:
                self._pending_url = url
                return
            if unmute:
                self._core.IsMuted = False
            self._core.Navigate(url)

        self._run_on_ui(go, wait=False)
        return self.state()

    def go_back(self) -> dict:
        self._run_on_ui(lambda: self._core.GoBack() if self._core and self._core.CanGoBack else None, wait=False)
        return self.state()

    def go_forward(self) -> dict:
        self._run_on_ui(lambda: self._core.GoForward() if self._core and self._core.CanGoForward else None, wait=False)
        return self.state()

    def reload(self) -> dict:
        self._run_on_ui(lambda: self._core.Reload() if self._core else None, wait=False)
        return self.state()

    def stop(self) -> dict:
        self._run_on_ui(lambda: self._core.Stop() if self._core else None, wait=False)
        return self.state()

    def _push_volume_on_ui(self, volume: int) -> None:
        if self._core is None:
            return
        level = normalize_volume_pct(volume)
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? window.__wmBrowserMedia.setVolume({level}) : '';"
        try:
            self._core.ExecuteScriptAsync(script)
        except Exception:
            pass

    def _push_muted_on_ui(self, muted: bool) -> None:
        if self._core is None:
            return
        want = "true" if muted else "false"
        script = f"{_BROWSER_EQ_SCRIPT}\nwindow.__wmBrowserMedia ? window.__wmBrowserMedia.setMuted({want}) : '';"
        try:
            self._core.ExecuteScriptAsync(script)
        except Exception:
            pass

    def set_volume(self, volume: object, *, cmd_seq: object = None) -> dict:
        level = normalize_volume_pct(volume)
        parsed_seq: int | None = None
        if cmd_seq is not None and type(cmd_seq) is not bool:
            try:
                parsed_seq = int(cmd_seq)
            except (TypeError, ValueError):
                parsed_seq = None
        with self._lock:
            if parsed_seq is not None and parsed_seq > 0:
                if parsed_seq < self._last_vol_cmd_seq:
                    return dict(self._state)
                self._last_vol_cmd_seq = parsed_seq
            self._app_volume = level
            self._vol_cmd_gen += 1
            self._state["volume"] = level
            self._bump_rev_locked()
        self._run_on_ui(lambda: self._push_volume_on_ui(level), wait=False)
        return self.state()

    def set_muted(self, muted: bool) -> dict:
        want = bool(muted)
        self._cancel_mute_fallback()
        with self._lock:
            self._auto_muted = False
            self._user_muted = want
            self._vol_cmd_gen += 1
            self._state["muted"] = want
            self._bump_rev_locked()
        if want:
            self._loopback.request_stop()

        def apply():
            if self._core is not None:
                self._core.IsMuted = want
                self._push_muted_on_ui(want)

        self._run_on_ui(apply, wait=False)
        return self.state()

    def set_adblock(self, enabled: bool) -> dict:
        with self._lock:
            self._state["adblock"] = bool(enabled)
            self._bump_rev_locked()
        return self.state()

    def clear_disk_cache(self) -> None:
        """Clear WebView2's live disk cache safely via CoreWebView2Profile when active."""
        if self._core is None:
            return

        def apply():
            if self._core is None:
                return
            try:
                from Microsoft.Web.WebView2.Core import CoreWebView2BrowsingDataKinds

                profile = getattr(self._core, "Profile", None)
                if profile is not None:
                    profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache)
            except Exception:
                pass

        self._run_on_ui(apply, wait=False)

    @staticmethod
    def _safe_non_reparse_path(root: Path, rel_parts: tuple[str, ...]) -> Path | None:
        try:
            root_resolved = root.resolve()
            cur = root
            for part in rel_parts:
                cur = cur / part
                st = os.lstat(cur)
                if stat.S_ISLNK(st.st_mode) or (getattr(st, "st_file_attributes", 0) & 0x400):
                    return None
                if not cur.resolve().is_relative_to(root_resolved):
                    return None
            return cur
        except OSError:
            return None

    def clear_cookies(self) -> dict:
        if self._core is not None:
            def apply():
                if self._core is None:
                    return
                cleared_profile = False
                try:
                    from Microsoft.Web.WebView2.Core import CoreWebView2BrowsingDataKinds

                    profile = getattr(self._core, "Profile", None)
                    if profile is not None:
                        kinds = (
                            CoreWebView2BrowsingDataKinds.Cookies
                            | CoreWebView2BrowsingDataKinds.LocalStorage
                            | CoreWebView2BrowsingDataKinds.IndexedDb
                            | CoreWebView2BrowsingDataKinds.CacheStorage
                            | CoreWebView2BrowsingDataKinds.ServiceWorkers
                        )
                        profile.ClearBrowsingDataAsync(kinds)
                        cleared_profile = True
                except Exception:
                    cleared_profile = False
                if not cleared_profile:
                    self._core.CookieManager.DeleteAllCookies()

            self._run_on_ui(apply, wait=True, timeout=3.0)
            return self.state()
        if self._creating:
            return self.state()
        # Browser control hasn't started yet: clear on-disk cookie DBs safely (verifying all ancestors).
        for rel_parts in (
            ("EBWebView", "Default", "Network", "Cookies"),
            ("EBWebView", "Default", "Network", "Cookies-journal"),
            ("EBWebView", "Default", "Network", "Cookies-wal"),
            ("EBWebView", "Default", "Network", "Cookies-shm"),
            ("EBWebView", "Default", "Cookies"),
            ("EBWebView", "Default", "Cookies-journal"),
            ("EBWebView", "Default", "Cookies-wal"),
            ("EBWebView", "Default", "Cookies-shm"),
        ):
            candidate = self._safe_non_reparse_path(self._user_data_folder, rel_parts)
            if candidate is not None and candidate.is_file():
                try:
                    candidate.unlink()
                except OSError:
                    pass
        return self.state()

    def _schedule_mute_fallback(self, delay_seconds: float) -> None:
        with self._lock:
            self._mute_gen += 1
            gen = self._mute_gen
            prev = self._mute_fallback_timer
            self._mute_fallback_timer = None
            if self._disposed or self._closing:
                timer = None
            else:
                def fallback_mute() -> None:
                    with self._lock:
                        if self._mute_gen != gen or self._disposed or self._closing:
                            return
                        self._mute_fallback_timer = None
                        still_audible = bool(self._state.get("playing_audio")) and not bool(self._state.get("muted"))
                        if not still_audible:
                            return
                        self._auto_muted = True
                        self._state["muted"] = True
                    self._loopback.request_stop()
                    self._run_on_ui(lambda: setattr(self._core, "IsMuted", True) if self._core is not None else None, wait=False)

                timer = threading.Timer(delay_seconds, fallback_mute)
                timer.daemon = True
                self._mute_fallback_timer = timer
        if prev is not None:
            try:
                prev.cancel()
            except Exception:
                pass
        if timer is not None:
            timer.start()

    def pause_media(self, *, auto_mute_fallback: bool = True) -> dict:
        self._cancel_mute_fallback()

        if self._core is None:
            if auto_mute_fallback:
                self._schedule_mute_fallback(0.22)
            return self.state()

        def apply():
            if self._core is None:
                return
            if not auto_mute_fallback or self._sync_scheduler is None:
                self._core.ExecuteScriptAsync(_PAUSE_MEDIA_SCRIPT)
                if auto_mute_fallback:
                    self._schedule_mute_fallback(2.6)
                return
            try:
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    paused_count = 0
                    try:
                        if not task.IsFaulted and not task.IsCanceled and task.Result:
                            paused_count = int(json.loads(task.Result) or 0)
                    except Exception:
                        paused_count = 0
                    # If nothing in DOM paused (e.g., cross-origin iframe), mute quickly;
                    # otherwise wait past Chromium's ~2s IsDocumentPlayingAudio hold.
                    self._schedule_mute_fallback(2.6 if paused_count > 0 else 0.25)

                self._core.ExecuteScriptAsync(_PAUSE_MEDIA_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                self._schedule_mute_fallback(2.6)

        if not self._run_on_ui(apply, wait=False) and auto_mute_fallback:
            self._schedule_mute_fallback(0.22)
        return self.state()

    def toggle_play(self, *, play: bool | None = None) -> dict:
        with self._lock:
            currently_playing = bool(self._state.get("playing_audio")) and not self._auto_muted
        want_play = (not currently_playing) if play is None else bool(play)
        if not want_play:
            return self.pause_media(auto_mute_fallback=True)
        self._cancel_mute_fallback()
        unmute = False
        with self._lock:
            if self._auto_muted or self._state.get("muted"):
                self._auto_muted = False
                self._user_muted = False
                self._vol_cmd_gen += 1
                self._state["muted"] = False
                unmute = True

        def resume_on_ui():
            if self._core is None:
                return
            if unmute:
                self._core.IsMuted = False
                self._push_muted_on_ui(False)
            self._core.ExecuteScriptAsync(_RESUME_MEDIA_SCRIPT)

        self._run_on_ui(resume_on_ui, wait=False)
        return self.state()

    def inspect_page(self, timeout: float = 2.5) -> dict:
        snap = self.state()
        if not snap["ready"] or self._core is None or self._sync_scheduler is None:
            return {
                "url": snap["url"],
                "title": snap["title"],
                "artwork": snap["favicon"],
                "streams": [],
            }
        done = threading.Event()
        result: list = [None]

        def run_script():
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = task.Result
                            if raw:
                                inner = json.loads(raw)
                                if isinstance(inner, str):
                                    result[0] = json.loads(inner)
                    except Exception:
                        result[0] = None
                    finally:
                        done.set()

                self._core.ExecuteScriptAsync(_INSPECT_PAGE_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                done.set()

        if self._run_on_ui(run_script, wait=False):
            done.wait(timeout)
        info = result[0] if isinstance(result[0], dict) else {}
        url = snap["url"]
        title = clean_text(info.get("title") or snap["title"])
        artwork = optional_artwork_url(info.get("artwork")) or snap["favicon"]
        streams = []
        for entry in info.get("streams") or []:
            if not isinstance(entry, dict):
                continue
            try:
                stream_url = normalize_web_url(entry.get("url", ""))
            except ValueError:
                continue
            kind = "video" if entry.get("kind") == "video" else "audio"
            streams.append({"url": stream_url, "kind": kind})
        return {"url": url, "title": title, "artwork": artwork, "streams": streams[:8]}

    def collect_links(self, timeout: float = 3.0) -> dict:
        """Scan the active page DOM for playable video/audio cards with thumbnails."""
        snap = self.state()
        if not snap["ready"] or self._core is None or self._sync_scheduler is None:
            return {"page": {"url": snap["url"], "title": snap["title"]}, "items": []}
        done = threading.Event()
        result: list = [None]

        def run_script():
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from System import Action, String
                from System.Threading.Tasks import Task

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = task.Result
                            if raw:
                                inner = json.loads(raw)
                                if isinstance(inner, str):
                                    result[0] = json.loads(inner)
                    except Exception:
                        result[0] = None
                    finally:
                        done.set()

                self._core.ExecuteScriptAsync(_COLLECT_LINKS_SCRIPT).ContinueWith(
                    Action[Task[String]](on_done), self._sync_scheduler
                )
            except Exception:
                done.set()

        if self._run_on_ui(run_script, wait=False):
            done.wait(timeout)
        raw_data = result[0] if isinstance(result[0], dict) else {}
        page = raw_data.get("page") if isinstance(raw_data.get("page"), dict) else {}
        cleaned_items = []
        seen: set[str] = set()
        for entry in raw_data.get("items") or []:
            if not isinstance(entry, dict):
                continue
            try:
                item_url = normalize_web_url(entry.get("url", ""))
            except ValueError:
                continue
            if item_url in seen:
                continue
            seen.add(item_url)
            title = clean_text(entry.get("title", ""), 160)
            if not title:
                continue
            artwork = optional_artwork_url(entry.get("artwork", "")) or youtube_thumbnail_for_url(item_url)
            cleaned_items.append({
                "url": item_url,
                "title": title,
                "artwork": artwork,
                "channel": clean_text(entry.get("channel", ""), 80),
                "duration": clean_text(entry.get("duration", ""), 24),
                "kind": "audio" if entry.get("kind") == "audio" else "video",
            })
            if len(cleaned_items) >= 60:
                break
        return {
            "page": {
                "url": snap["url"],
                "title": clean_text(page.get("title") or snap["title"], 160),
            },
            "items": cleaned_items,
        }

    def capture_preview(self, timeout: float = 0.6) -> str:
        """Capture a quick JPEG preview of the live browser page for modal backdrops."""
        snap = self.state()
        if not snap["ready"] or not snap["visible"] or self._core is None or self._sync_scheduler is None:
            return ""
        done = threading.Event()
        encoded = [""]

        def run_capture():
            stream = None
            try:
                if self._core is None or self._sync_scheduler is None:
                    done.set()
                    return
                from Microsoft.Web.WebView2.Core import CoreWebView2CapturePreviewImageFormat
                from System import Action
                from System.IO import MemoryStream
                from System.Threading.Tasks import Task

                stream = MemoryStream()

                def on_done(task):
                    try:
                        if not task.IsFaulted and not task.IsCanceled:
                            raw = bytes(stream.ToArray())
                            if raw:
                                encoded[0] = "data:image/jpeg;base64," + base64.b64encode(raw).decode("ascii")
                    except Exception:
                        encoded[0] = ""
                    finally:
                        try:
                            stream.Dispose()
                        except Exception:
                            pass
                        done.set()

                self._core.CapturePreviewAsync(
                    CoreWebView2CapturePreviewImageFormat.Jpeg, stream
                ).ContinueWith(Action[Task](on_done), self._sync_scheduler)
            except Exception:
                if stream is not None:
                    try:
                        stream.Dispose()
                    except Exception:
                        pass
                done.set()

        if self._run_on_ui(run_capture, wait=False):
            done.wait(timeout)
        return encoded[0]

    def _dispose_control_on_ui(self) -> None:
        control = self._webview
        self._webview = None
        self._core = None
        self._creating = False
        if control is not None:
            try:
                control.Visible = False
                if self._form is not None and not self._form.IsDisposed:
                    self._form.Controls.Remove(control)
                control.Dispose()
            except Exception:
                pass

    def begin_close_on_ui(self) -> None:
        """Non-blocking teardown called from window.events.closing on the WinForms UI thread."""
        self._closing = True
        self._cancel_mute_fallback()
        self._cancel_meta_refresh()
        self._loopback.close_async()
        with self._lock:
            self._state["playing_audio"] = False
            self._state["browser_pid"] = 0
            self._state["ready"] = False
            self._state["visible"] = False
        self._dispose_control_on_ui()

    def destroy_host_window(self) -> None:
        """Close the main native pywebview window during /api/shutdown exit."""
        win = self._window
        if win is None:
            return
        try:
            win.destroy()
        except Exception:
            pass

    def shutdown(self, timeout: float = 2.0) -> bool:
        self._closing = True
        self._cancel_mute_fallback()
        self._cancel_meta_refresh()
        with self._lock:
            self._state["playing_audio"] = False
            self._state["browser_pid"] = 0
            self._state["ready"] = False
            self._state["visible"] = False
        stopped = self._loopback.stop(timeout=timeout, permanent=True)
        if not self._disposed:
            try:
                self._run_on_ui(self._dispose_control_on_ui, wait=True, timeout=min(1.0, max(0.2, timeout)))
            except Exception:
                pass
            finally:
                self._disposed = True
        return stopped
