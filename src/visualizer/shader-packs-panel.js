/** One server job, visible from both Settings and Scenes. */
import { controlRequest } from '../lib/capture-client.js';
import { createPacksDrawer, MODEL3D_PACKS_TEXT } from './model3d-packs-panel.js';

const BASE = '/api/v1/shaders-packs';
const drawers = new Map();
// Both surfaces can observe the same completion, even across modal lifetimes.
const completed = new Set();
const countLabel = (n) => n + (n === 1 ? ' shader' : ' shaders');

function publish(change) {
  if (change.action === 'installed') {
    const key = change.jobId || change.packId;
    if (completed.has(key)) return;
    completed.add(key);
    if (completed.size > 64) completed.delete(completed.values().next().value);
  }
  for (const changed of drawers.values()) changed?.(change);
}

export const SHADER_PACKS_TEXT = Object.freeze({
  ...MODEL3D_PACKS_TEXT,
  toggle: 'Get Shader Packs',
  toggleTitle: 'Download WebGL2 scenes for the Visualizer',
  heading: 'Shader Packs',
  refreshTitle: 'Check GitHub for the latest shader packs',
  closeTitle: 'Hide shader packs',
  list: 'Shader packs',
  loading: 'Loading shader packs...',
  offline: 'Could not reach GitHub. Installed shaders are still available. Try Refresh when online.',
  failed: 'Could not load shader packs. Try Refresh.',
  empty: 'No shader packs are available right now.',
  folderInUse: 'Another file or folder is using this install location.',
  download: 'Install',
  downloadTitle: (title) => 'Install ' + title,
  removeTitle: (title) => 'Remove ' + title + ' from Scenes',
  done: (title) => 'Installed ' + title + '. Ready in Scenes.',
  removed: (title) => 'Removed ' + title + ' from Scenes.',
  preview: (names) => 'Includes ' + names.slice(0, 4).join(', '),
  countLabel,
  sharedJob: true,
});

export function createShaderPacksDrawer({ el, listen, onPacksChanged, settings = false, deps = {} }) {
  const request = deps.request || controlRequest;
  const labels = settings ? { ...SHADER_PACKS_TEXT, toggle: 'Manage Shader Packs' } : SHADER_PACKS_TEXT;
  const drawer = createPacksDrawer(BASE, labels, {
    el, listen,
    onPacksChanged(change) {
      if (change.action === 'installed') publish(change);
    },
    deps: {
      ...deps,
      async request(path, options) {
        const mutation = options?.method === 'POST';
        if (mutation && options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
        // A dispatched mutation belongs to the local service. Its reply
        // updates the other surface even if this drawer closes meanwhile.
        const data = await request(path, { ...options, ownConnection: true,
          signal: mutation ? AbortSignal.timeout(30000) : options?.signal });
        if (mutation) {
          if (path.endsWith('/install') && !data?.job?.jobId) completed.delete(data?.job?.packId);
          for (const peer of drawers.keys()) if (peer !== drawer) peer.syncStatus(data);
          if (path.endsWith('/install') && data?.job?.state === 'done') {
            publish({ action: 'installed', packId: data.job.packId, jobId: data.job.jobId });
          }
          if (path.endsWith('/remove') && typeof data?.removed === 'string' && data.removed) {
            publish({ action: 'removed', packId: data.removed });
          }
        }
        return data;
      },
    },
  });
  drawers.set(drawer, onPacksChanged);
  const destroy = drawer.destroy;
  drawer.destroy = () => {
    drawers.delete(drawer);
    if (!drawers.size) completed.clear();
    destroy();
  };
  return drawer;
}

export function bindShaderPackSettings(root, doc, request = controlRequest) {
  const summary = root.querySelector('[data-shader-count]');
  const slot = root.querySelector('[data-shader-manager]');
  const el = (tag, className, attrs = {}, text) => {
    const node = doc.createElement(tag);
    node.className = tag === 'button' ? className.replace('viz-btn viz-clip-go ', 'btn ') : className;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let pending;
  async function refresh() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const revision = drawer.revision;
    try {
      const data = await request(BASE + '/status', { signal: controller.signal, ownConnection: true });
      if (controller.signal.aborted) return;
      const packs = data.installed;
      const count = packs.reduce((sum, pack) => sum + pack.count, 0);
      summary.textContent = packs.length + (packs.length === 1 ? ' pack, ' : ' packs, ') + countLabel(count) + ' installed';
      drawer.syncStatus(data, revision);
    } catch {
      if (!controller.signal.aborted) summary.textContent = 'Shader counts unavailable.';
    }
  }
  const drawer = createShaderPacksDrawer({
    el, listen: (node, type, fn) => node.addEventListener(type, fn),
    onPacksChanged: refresh, settings: true, deps: { request },
  });
  root.querySelector('[data-shader-actions]').append(drawer.button);
  slot.append(drawer.drawer);
  refresh();
  return () => { pending?.abort(); drawer.destroy(); };
}
