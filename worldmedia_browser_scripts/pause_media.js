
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
