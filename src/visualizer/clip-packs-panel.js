/** Clip Scenes uses the same inline manager and download lifecycle as 3D Overlays. */
import { createPacksDrawer, MODEL3D_PACKS_TEXT } from './model3d-packs-panel.js';

export const CLIP_PACKS_TEXT = Object.freeze({
  ...MODEL3D_PACKS_TEXT,
  toggle: 'Get Clip Packs',
  toggleTitle: 'Download video clips for the Built-in source',
  heading: 'Clip Packs',
  refreshTitle: 'Check GitHub for the latest clip packs',
  closeTitle: 'Hide clip packs',
  list: 'Clip packs',
  loading: 'Loading clip packs...',
  offline: 'Could not reach GitHub. Installed clips are still available. Try Refresh when online.',
  failed: 'Could not load clip packs. Try Refresh.',
  empty: 'No clip packs are available right now.',
  download: 'Install',
  countLabel: (count) => `${count} clip${count === 1 ? '' : 's'}`,
});

export function createClipPacksDrawer(options) {
  return createPacksDrawer('/api/v1/clips-packs', CLIP_PACKS_TEXT, options);
}
