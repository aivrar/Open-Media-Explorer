
(() => {
  const MAX_ITEMS = 60;
  const wm = window.__wmBrowserMedia;
  const serialize = (wm && typeof wm.stringify === 'function') ? wm.stringify : JSON.stringify;
  const bare = (wm && typeof wm.bare === 'function')
    ? wm.bare
    : (fields) => Object.assign(Object.create(null), fields);
  const bareList = (wm && typeof wm.bareList === 'function')
    ? wm.bareList
    : (list) => Object.setPrototypeOf(list, null);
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
    items.push(bare({
      url,
      title,
      artwork: absUrl(entry.artwork || ''),
      channel: clean(entry.channel || '', 80),
      duration: clean(entry.duration || '', 24),
      kind: String(entry.kind || 'video'),
    }));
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

  return serialize(bare({
    page: bare({
      url: String(location.href || ''),
      title: clean((document.title || '').replace(/\s*-\s*YouTube$/i, '')),
    }),
    items: bareList(items),
  }));
})()
