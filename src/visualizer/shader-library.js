import { orderedScenes, shaderScenes } from './scenes.js';
import { createShaderPacksDrawer } from './shader-packs-panel.js';

/** Update the per-tab arrays shared with the switcher and Previous/Next.
 * A failed scan keeps the last good results from that source. */
export function createShaderLibrary({
  request, el, listen, body, mode, scenes, ordered, knownIds, sceneList, onChange,
}) {
  const baseCount = scenes.length;
  const knownCount = knownIds.length;
  const sources = ['/api/v1/shaders-packs/manifest', '/api/v1/shaders/manifest'];
  const rows = [[], []];
  const note = el('p', 'viz-mood', { role: 'status' });
  const scanNote = el('p', 'viz-mood', { role: 'status' });
  const rescan = el('button', 'viz-btn viz-clip-go', { type: 'button', title: 'Rescan installed and personal shaders' }, 'Rescan');
  const tools = el('div', 'viz-scene-tools');
  const drawer = createShaderPacksDrawer({ el, listen, deps: { request }, onPacksChanged: refresh });
  tools.append(drawer.button, rescan);
  rescan.hidden = mode !== 'webgl2';
  body.append(tools, drawer.drawer, scanNote, note);
  let active = false;
  let scanned = false;
  let pending;
  let rescanAll = false;
  const changedPacks = new Set();
  function say(message) {
    note.hidden = !message;
    note.textContent = message;
  }
  scanNote.hidden = true;
  say(mode === 'webgl2' ? '' : 'Shader scenes require WebGL 2. Built-in scenes remain available.');

  async function refresh(change) {
    if (!active || !request || mode !== 'webgl2') return;
    if (change?.action === 'rescan') rescanAll = true;
    if (change?.action === 'installed') changedPacks.add(change.packId);
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    if (change?.action === 'removed') {
      const removed = new Set(rows[0].filter((entry) => entry.shader.packId === change.packId).map((entry) => entry.id));
      rows[0] = rows[0].filter((entry) => entry.shader.packId !== change.packId);
      publish({ removed });
    }
    const results = await Promise.allSettled(sources.map(async (path) => {
      const data = await request(path, { signal: controller.signal, ownConnection: true });
      if (!Array.isArray(data?.shaders)) throw new Error('Missing shaders');
      return data;
    }));
    if (controller.signal.aborted) return;
    results.forEach((result, i) => {
      if (result.status !== 'fulfilled') return;
      rows[i] = shaderScenes(result.value.shaders, request, sources[i].replace('manifest', 'files/'));
      if (result.value.job?.state === 'running') drawer.syncStatus(result.value);
    });
    const failed = results.some((result) => result.status === 'rejected');
    scanned = !failed;
    scanNote.hidden = !failed;
    scanNote.textContent = failed ? 'Some shader folders could not be read. Try Rescan.' : '';
    const updates = { rescan: rescanAll, packs: new Set(changedPacks) };
    rescanAll = false;
    changedPacks.clear();
    publish(updates);
  }

  function publish(change) {
    const entries = [...new Map(rows.flat().map((entry) => [entry.id, entry])).values()];
    const updated = entries.length !== scenes.length - baseCount
      || entries.some((entry, index) => entry !== scenes[baseCount + index]);
    if (updated) {
      scenes.splice(baseCount, Infinity, ...entries);
      knownIds.splice(knownCount, Infinity, ...entries.map((entry) => entry.id));
      ordered.splice(0, Infinity, ...orderedScenes(scenes));
      sceneList.setScenes(ordered);
    }
    onChange(change, updated);
  }

  function selectionAfterScan(choice, switcher, change) {
    const wanted = scenes.find((entry) => entry.id === choice);
    const current = switcher?.current;
    const missingChoice = !wanted && choice.startsWith('shader_') && (scanned || change.removed?.has(choice));
    const missingCurrent = current?.startsWith('shader_') && !switcher.busy && !scenes.some((entry) => entry.id === current);
    if (missingChoice || missingCurrent) {
      say('This shader is unavailable. Install its pack or rescan your personal shaders.');
      return 'fallback';
    }
    if (!wanted?.shader) return null;
    if (switcher?.wanted !== choice) return 'select';
    if (change.rescan || change.packs?.has(wanted.shader.packId)) return 'reload';
    return null;
  }
  listen(rescan, 'click', () => refresh({ action: 'rescan' }));
  return {
    drawer, refresh, say, selectionAfterScan,
    get scanned() { return scanned; },
    start() { if (!active) { active = true; refresh(); } },
    destroy() { active = false; pending?.abort(); drawer.destroy(); },
  };
}
