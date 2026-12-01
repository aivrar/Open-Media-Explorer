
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
