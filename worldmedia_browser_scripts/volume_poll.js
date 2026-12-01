
(() => {
  if (!window.__wmBrowserMedia) return '';
  if (typeof window.__wmBrowserMedia.getVolumeStateJson === 'function') {
    return window.__wmBrowserMedia.getVolumeStateJson();
  }
  if (typeof window.__wmBrowserMedia.getVolumeState !== 'function') return '';
  const wm = window.__wmBrowserMedia;
  const serialize = typeof wm.stringify === 'function' ? wm.stringify : JSON.stringify;
  const state = wm.getVolumeState();
  return serialize(state && typeof state === 'object'
    ? Object.assign(Object.create(null), state)
    : state);
})()
