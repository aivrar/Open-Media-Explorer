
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
