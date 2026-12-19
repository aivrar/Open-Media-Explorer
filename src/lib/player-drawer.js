// Browser audio and capture jobs can own the footer without a native item.
// Manual collapse still uses the separate restore strip.
export function syncPlayerDrawer(app, bar) {
  const open = !bar.classList.contains('is-collapsed')
    && (!bar.classList.contains('is-idle') || bar.classList.contains('is-capture-only'));
  bar.inert = !open;
  app?.classList.toggle('has-player', open);
}
