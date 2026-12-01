
(() => {
  if (!window.__wmBrowserMedia) return '';
  if (typeof window.__wmBrowserMedia.getVolumeStateJson === 'function') {
    return window.__wmBrowserMedia.getVolumeStateJson();
  }
  if (typeof window.__wmBrowserMedia.getVolumeState !== 'function') return '';
  return JSON.stringify(window.__wmBrowserMedia.getVolumeState());
})()
