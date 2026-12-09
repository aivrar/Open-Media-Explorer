/* 3D Overlays: a big My 3D Folder (more models than one search used to give)
   is searched, listed, counted and shuffled in full; the outside sites are
   still asked for few models at a time. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeVisualizerExtras } from '../src/lib/visualizer-settings.js';
import { buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import {
  MODEL3D_BUILTIN_PACKS_MANIFEST, MODEL3D_NETWORK_DEFAULT, MODEL3D_NETWORK_MAX, MODEL3D_PACK_MAX_MODELS, resetModel3dCaches, searchModels3d,
} from '../src/visualizer/model3d-search.js';
import { createModel3dController } from '../src/visualizer/model3d-controller.js';
import { MODEL3D_RESULTS_SHOWN, MODEL3D_TEXT } from '../src/visualizer/model3d-panel.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeNodeEl, settle } from './helpers/visualizer-fakes.js';

const FOLDER_SIZE = 130;
const fileOf = (index) => `model_${String(index).padStart(3, '0')}.glb`;
const folderManifest = (count) => ({
  version: 1,
  models: Array.from({ length: count }, (_, index) => ({
    id: `user3d:${fileOf(index)}`, title: `Model ${index}`, file: fileOf(index), tags: index % 26 === 0 ? ['robot'] : [], animated: false,
  })),
});

/** Every site answers with as many models as it is asked for (and records the ask). */
function busyNetwork(folder = FOLDER_SIZE) {
  const calls = [];
  const polyhaven = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`ph_${index}`, { name: `Haven ${index}`, tags: [], download_count: 1000 - index }]));
  return {
    calls,
    deps: {
      getLocalJson: async () => ({ version: 1, models: [] }),
      getUserPackJson: async (url) => (url === MODEL3D_BUILTIN_PACKS_MANIFEST ? { version: 1, models: [] } : folderManifest(folder)),
      async getJson(url) {
        calls.push(url);
        const params = new URL(url).searchParams;
        if (url.startsWith('https://archive.org/advancedsearch.php')) {
          const rows = Number(params.get('rows'));
          return { response: { docs: Array.from({ length: rows }, (_, index) => ({ identifier: `ia_${index}`, title: `IA ${index}` })) } };
        }
        if (url.startsWith('https://commons.wikimedia.org/')) {
          const count = Number(params.get('gsrlimit'));
          const pages = {};
          for (let index = 0; index < count; index += 1) {
            pages[index] = { pageid: index, index, title: `File:Thing_${index}.stl`, imageinfo: [{ url: `https://upload.wikimedia.org/a/T${index}.stl`, size: 100 }] };
          }
          return { query: { pages } };
        }
        if (url === 'https://api.polyhaven.com/assets?type=models') return polyhaven;
        throw new Error(`unexpected ${url}`);
      },
      getArrayBuffer: async () => { throw new Error('no downloads in this test'); },
    },
  };
}
const asked = (calls, part, name) => Number(new URL(calls.find((url) => url.includes(part))).searchParams.get(name));

function panelKit() {
  const el = (tag, className, attributes = {}, text) => {
    const node = new FakeNodeEl(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const selectField = (label, className, choices) => {
    const field = el('label', 'viz-field');
    const select = el('select', `viz-select ${className}`, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    field.append(el('span', 'viz-label', {}, label), select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const field = el('label', 'viz-minor');
    const box = el('input', className, { type: 'checkbox' });
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  return {
    el, selectField, checkField, listen: (target, name, fn) => target.addEventListener(name, fn), section: { body: el('div', 'viz-section-body') },
  };
}

/** A controller over the real search and `searchDeps`; every load recorded. */
function folderFlow({ sources = ['user-pack'], searchDeps, query = '' } = {}) {
  const loaded = [];
  const options = [];
  const mesh = buildBuiltinMesh('builtin:torus_knot');
  const flow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dSources: sources, visualizer3dQuery: query }),
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(11),
    clock: () => 0,
    deps: {
      searchModels3d: (given) => {
        options.push(given);
        return searchModels3d({ ...given, deps: searchDeps });
      },
      loadModel3dMesh: async (card) => {
        loaded.push(card.id);
        return mesh;
      },
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  return { flow, loaded, options };
}
const FRAME = { time: 0, dt: 1 / 30, still: false, audio: {}, beat: {} };
const idle = () => settle(() => false, 30);
/** Clicks a result row's button (the list answers through one listener). */
function clickRow(panel, button) {
  const event = new Event('click');
  Object.defineProperty(event, 'target', { value: button });
  panel.results.dispatchEvent(event);
}
const rowButton = (row, act) => row.children.find((node) => node.getAttribute?.('data-act') === act);

test('searchModels3d: a whole My 3D Folder of 130 models comes back (not 24 or 60) and its size is reported', async () => {
  resetModel3dCaches();
  assert.equal(MODEL3D_PACK_MAX_MODELS, 2000);
  const { deps } = busyNetwork();
  const totals = [];
  const onUserPackTotal = (count) => totals.push(count);
  const all = await searchModels3d({ sources: ['user-pack'], limit: MODEL3D_PACK_MAX_MODELS, deps, onUserPackTotal });
  assert.equal(all.length, FOLDER_SIZE);
  assert.deepEqual(all.map((card) => card.identifier), Array.from({ length: FOLDER_SIZE }, (_, index) => fileOf(index)));
  assert.deepEqual(totals, [FOLDER_SIZE]);
  // The old default limit still gives 24; a query narrows, the folder size stays.
  assert.equal((await searchModels3d({ sources: ['user-pack'], deps })).length, 24);
  const robots = await searchModels3d({ sources: ['user-pack'], query: 'robot', limit: MODEL3D_PACK_MAX_MODELS, deps, onUserPackTotal });
  assert.deepEqual(robots.map((card) => card.identifier), [0, 26, 52, 78, 104].map(fileOf));
  assert.deepEqual(totals, [FOLDER_SIZE, FOLDER_SIZE]);
  // More than 2000 in the folder: 2000; a limit past 2000 is 2000.
  const huge = busyNetwork(2100);
  assert.equal((await searchModels3d({ sources: ['user-pack'], limit: 5000, deps: huge.deps })).length, MODEL3D_PACK_MAX_MODELS);
  // A folder that cannot be read reports no size.
  const offline = { ...deps, getUserPackJson: async () => { throw new Error('offline'); } };
  assert.deepEqual(await searchModels3d({ sources: ['user-pack'], deps: offline, onUserPackTotal }), []);
  assert.equal(totals.length, 2);
});

test('searchModels3d: the outside sites are still asked for few models, even with the whole folder wanted', async () => {
  resetModel3dCaches();
  assert.deepEqual([MODEL3D_NETWORK_MAX, MODEL3D_NETWORK_DEFAULT], [60, 24]);
  const sources = ['builtin', 'user-pack', 'internet-archive', 'wikimedia', 'polyhaven'];
  const big = busyNetwork();
  const mixed = await searchModels3d({ sources, limit: MODEL3D_PACK_MAX_MODELS, deps: big.deps });
  assert.equal(asked(big.calls, 'archive.org/advancedsearch', 'rows'), MODEL3D_NETWORK_DEFAULT);
  assert.equal(asked(big.calls, 'commons.wikimedia.org', 'gsrlimit'), Math.min(50, MODEL3D_NETWORK_DEFAULT * 2));
  const count = (source) => mixed.filter((card) => card.source === source).length;
  assert.equal(count('user-pack'), FOLDER_SIZE, 'every folder model, mixed with the others');
  for (const source of ['internet-archive', 'wikimedia', 'polyhaven']) assert.equal(count(source), MODEL3D_NETWORK_DEFAULT, source);
  assert.ok(count('builtin') > 0);
  assert.equal(new Set(mixed.map((card) => card.id)).size, mixed.length);
  // Up to 60 the limit is passed on as before; never more than 60.
  for (const [limit, rows] of [[24, 24], [60, 60], [61, 24], [5000, 24]]) {
    resetModel3dCaches();
    const net = busyNetwork();
    const found = await searchModels3d({ sources: ['internet-archive', 'polyhaven'], limit, deps: net.deps });
    assert.equal(asked(net.calls, 'archive.org/advancedsearch', 'rows'), rows, `limit ${limit}`);
    const haven = found.filter((card) => card.source === 'polyhaven').length;
    assert.equal(haven, limit > MODEL3D_NETWORK_MAX ? rows : limit / 2, `limit ${limit}: Poly Haven gives at most ${rows}`);
  }
});

test('Free-Flow with My 3D Folder: all 130 models are listed, counted and shuffled, and Next reaches every one of them', async () => {
  resetModel3dCaches();
  const { deps } = busyNetwork();
  const { flow, loaded, options } = folderFlow({ searchDeps: deps });
  assert.equal(flow.userPackTotal, null);
  assert.equal(flow.panel.userPackNote.textContent, MODEL3D_TEXT.userPackNote, 'before the folder is read');
  flow.tick(FRAME, { bars: 0 });
  await settle(() => flow.active !== null);
  await idle();
  assert.equal(options[0].limit, MODEL3D_PACK_MAX_MODELS, 'the whole folder is asked for');
  assert.equal(flow.active.source, 'user-pack');
  // On with the saved sources: the refill fills the list and the count too.
  assert.equal(flow.userPackTotal, FOLDER_SIZE);
  assert.equal(flow.results.length, FOLDER_SIZE);
  assert.equal(flow.queue.length, FOLDER_SIZE - 1, 'all but the one showing wait in the shuffle');
  assert.equal(new Set([flow.active.id, ...flow.queue.map((card) => card.id)]).size, FOLDER_SIZE);
  assert.notDeepEqual(flow.queue.map((card) => card.id), flow.results.filter((card) => card.id !== flow.active.id).map((card) => card.id), 'shuffled');
  assert.equal(flow.panel.results.hidden, false);
  assert.equal(flow.panel.results.children.length, FOLDER_SIZE, 'every folder model listed, not 12');
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 130 models ready to shuffle (WorldMediaWindows-data/models3d)');
  assert.equal(flow.panel.userPackNote.hidden, false);
  // Next goes through every model of the folder, the late ones too.
  const seen = new Set([flow.active.id]);
  for (let step = 1; step < FOLDER_SIZE; step += 1) {
    await flow.next();
    seen.add(flow.active.id);
  }
  assert.equal(seen.size, FOLDER_SIZE);
  assert.ok(seen.has(`user3d:${fileOf(FOLDER_SIZE - 1)}`) && loaded.includes(`user3d:${fileOf(100)}`));
  // A search lists and queues them all again.
  await flow.search('');
  assert.equal(flow.results.length, FOLDER_SIZE);
  assert.equal(flow.queue.length, FOLDER_SIZE);
  assert.equal(flow.panel.results.children.length, FOLDER_SIZE);
  // Play and + Add work on a row far down the list.
  const row = flow.panel.results.children[117];
  assert.equal(rowButton(row, 'play').getAttribute('data-index'), '117');
  clickRow(flow.panel, rowButton(row, 'play'));
  await settle(() => flow.active?.id === flow.results[117].id);
  assert.equal(flow.active.id, flow.results[117].id);
  clickRow(flow.panel, rowButton(flow.panel.results.children[117], 'add'));
  assert.deepEqual(flow.saved.map((card) => card.id), [flow.results[117].id]);
  // A query narrows Free-Flow: the note says how many of the folder are in it.
  await flow.search('robot');
  assert.equal(flow.results.length, 5);
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 5 of 130 models in this search (WorldMediaWindows-data/models3d)');
  flow.destroy();
});

test('the results list: 12 rows for the outside sites, then every further My 3D Folder model, each row keeping its own index', async () => {
  resetModel3dCaches();
  const { deps } = busyNetwork();
  const { flow } = folderFlow({ sources: ['user-pack', 'internet-archive', 'polyhaven'], searchDeps: deps });
  await flow.search('');
  const rows = flow.panel.results.children;
  const indexes = rows.map((row) => Number(rowButton(row, 'play').getAttribute('data-index')));
  assert.equal(flow.results.length, FOLDER_SIZE + 2 * MODEL3D_NETWORK_DEFAULT);
  assert.deepEqual(indexes.slice(0, MODEL3D_RESULTS_SHOWN), Array.from({ length: MODEL3D_RESULTS_SHOWN }, (_, index) => index));
  assert.ok(indexes.slice(MODEL3D_RESULTS_SHOWN).every((index) => flow.results[index].source === 'user-pack'), 'outside models past 12 are not listed');
  assert.equal(indexes.filter((index) => flow.results[index].source === 'user-pack').length, FOLDER_SIZE, 'every folder model is');
  for (const row of rows) {
    const index = Number(rowButton(row, 'play').getAttribute('data-index'));
    assert.equal(rowButton(row, 'play').getAttribute('title'), MODEL3D_TEXT.playTitle(flow.results[index].title));
  }
  flow.destroy();
  // Outside sites only: still 12 rows.
  const remote = folderFlow({ sources: ['internet-archive', 'wikimedia'], searchDeps: deps });
  await remote.flow.search('');
  assert.equal(remote.options[0].limit, 24, 'no folder: the usual 24');
  assert.ok(remote.flow.results.length > MODEL3D_RESULTS_SHOWN);
  assert.equal(remote.flow.panel.results.children.length, MODEL3D_RESULTS_SHOWN);
  remote.flow.destroy();
});

test('My 3D Folder note: the folder size once read (0 says none found), and Saved says it is the saved models only', async () => {
  resetModel3dCaches();
  const empty = { ...busyNetwork().deps, getUserPackJson: async () => ({ version: 1, models: [] }) };
  const { flow } = folderFlow({ searchDeps: empty });
  await flow.search('');
  assert.equal(flow.userPackTotal, 0);
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 0 .glb files found in WorldMediaWindows-data/models3d');
  assert.equal(flow.panel.searchNote.textContent, MODEL3D_TEXT.userPackEmpty);
  const pool = flow.panel.poolButtons[1];
  assert.equal(pool.textContent, 'Saved (0)');
  assert.match(pool.getAttribute('title'), /saved with \+ Add or the star/);
  assert.match(pool.getAttribute('title'), /My 3D Folder play in Free-Flow/);
  flow.destroy();
  assert.equal(MODEL3D_TEXT.userPackCount(1, 1), 'My 3D Folder: 1 model ready to shuffle (WorldMediaWindows-data/models3d)');
  assert.equal(MODEL3D_TEXT.userPackCount(123, 123), 'My 3D Folder: 123 models ready to shuffle (WorldMediaWindows-data/models3d)');
  assert.equal(MODEL3D_TEXT.userPackCount(123, 3), 'My 3D Folder: 3 of 123 models in this search (WorldMediaWindows-data/models3d)');
});

test('labels: the saved pool says Saved (count), the My 3D Folder pill shows its model count once read', async () => {
  resetModel3dCaches();
  // Nothing on the panel says My 3D Models any more, so Saved and My 3D Folder never mix up.
  for (const [key, value] of Object.entries(MODEL3D_TEXT)) {
    const text = typeof value === 'function' ? value('X') : value;
    if (typeof text === 'string') assert.doesNotMatch(text, /My 3D Models/, key);
  }
  assert.equal(MODEL3D_TEXT.poolSaved(0), 'Saved (0)');
  assert.equal(MODEL3D_TEXT.saved, 'Saved 3D Models');
  const pill = (flow) => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === 'user-pack');
  const { deps } = busyNetwork();
  const { flow } = folderFlow({ searchDeps: deps });
  assert.equal(flow.userPackTotal, null);
  assert.equal(pill(flow).textContent, 'My 3D Folder', 'before the folder is read');
  assert.equal(flow.panel.poolButtons[1].textContent, 'Saved (0)');
  flow.tick(FRAME, { bars: 0 });
  await settle(() => flow.active !== null);
  await idle();
  assert.equal(pill(flow).textContent, 'My 3D Folder (130)', 'the refill on opening counts the folder');
  assert.match(pill(flow).getAttribute('title'), /models3d folder/);
  flow.save();
  assert.equal(flow.panel.poolButtons[1].textContent, 'Saved (1)');
  assert.equal(flow.panel.poolButtons[0].textContent, 'Free-Flow');
  // The other pills keep their plain names.
  assert.deepEqual(flow.panel.sourceButtons.filter((node) => node !== pill(flow)).map((node) => node.textContent), ['Built-in', 'Internet Archive', 'Wikimedia', 'Poly Haven']);
  // The folder cannot be read any more: back to the plain name.
  flow.setOn(false);
  flow.setSources(['builtin', 'user-pack']);
  assert.equal(flow.userPackTotal, null);
  assert.equal(pill(flow).textContent, 'My 3D Folder');
  flow.destroy();
  // An empty folder says (0).
  resetModel3dCaches();
  const empty = { ...busyNetwork().deps, getUserPackJson: async () => ({ version: 1, models: [] }) };
  const none = folderFlow({ searchDeps: empty });
  await none.flow.search('');
  assert.equal(none.flow.userPackTotal, 0);
  assert.equal(pill(none.flow).textContent, 'My 3D Folder (0)');
  none.flow.destroy();
});

test('My 3D Folder count stays accurate on Hide, clearing search, source toggles, and offline reads', async () => {
  resetModel3dCaches();
  let offline = false;
  const baseDeps = busyNetwork().deps;
  const searchDeps = {
    ...baseDeps,
    getUserPackJson: async (...args) => {
      if (offline) throw new Error('offline');
      return baseDeps.getUserPackJson(...args);
    },
  };
  const { flow } = folderFlow({ searchDeps });
  flow.tick(FRAME, { bars: 0 });
  await settle(() => flow.active !== null);
  await idle();
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 130 models ready to shuffle (WorldMediaWindows-data/models3d)');

  // Hiding the active folder model narrows the count at once.
  await flow.hide();
  assert.equal(flow.results.length, FOLDER_SIZE - 1);
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 129 of 130 models in this search (WorldMediaWindows-data/models3d)');

  // Clearing a narrowed query restores the full unhidden count.
  await flow.search('robot');
  assert.ok(flow.results.length <= 5);
  await flow.search('');
  assert.equal(flow.results.length, FOLDER_SIZE - 1);
  assert.equal(flow.panel.userPackNote.textContent, 'My 3D Folder: 129 of 130 models in this search (WorldMediaWindows-data/models3d)');

  // Switching away from My 3D Folder and back while off does not flash a stale "0 of 130".
  flow.setSources(['builtin'], { refresh: true });
  await idle();
  flow.setOn(false);
  flow.setSources(['builtin', 'user-pack']);
  assert.equal(flow.userPackTotal, null);
  assert.equal(flow.panel.userPackNote.textContent, MODEL3D_TEXT.userPackNote);

  // Turning back on while the folder server is unreachable clears any prior folder count.
  flow.setOn(true);
  await flow.search('');
  assert.equal(flow.userPackTotal, FOLDER_SIZE);
  offline = true;
  await flow.search('');
  assert.equal(flow.userPackTotal, null);
  assert.equal(flow.panel.userPackNote.textContent, MODEL3D_TEXT.userPackNote);
  flow.destroy();
});

test('My 3D Folder files: ASCII and CRLF; the server allows 2000 models and a 2 MB manifest', () => {
  for (const file of ['tests/visualizer-3d-user-folder.test.js', 'worldmedia_models3d.py']) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'latin1');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, file);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, `${file}: CRLF`);
  }
  const server = readFileSync(new URL('../worldmedia_models3d.py', import.meta.url), 'latin1');
  assert.match(server, /^MAX_MODELS = 2000\r$/m);
  assert.match(server, /^MAX_MANIFEST_BYTES = 2 \* 1024 \* 1024\r$/m);
});
