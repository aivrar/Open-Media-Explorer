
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
  const playback = window.__wmBrowserMedia && typeof window.__wmBrowserMedia.getPlaybackState === 'function'
    ? window.__wmBrowserMedia.getPlaybackState()
    : null;
  const wm = window.__wmBrowserMedia;
  const serialize = (wm && typeof wm.stringify === 'function') ? wm.stringify : JSON.stringify;
  const bare = (wm && typeof wm.bare === 'function')
    ? wm.bare
    : (fields) => Object.assign(Object.create(null), fields);
  return serialize(bare({
    url: String(location.href || ''),
    doc_title: String(document.title || ''),
    title: mediaTitle,
    artist,
    artwork,
    eq_status: eq.state || 'idle',
    eq_reason: eq.reason || '',
    volume: vol,
    playback,
  }));
})()
