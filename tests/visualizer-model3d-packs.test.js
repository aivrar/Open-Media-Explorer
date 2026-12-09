import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeVisualizerExtras } from '../src/lib/visualizer-settings.js';
import { BUILTIN_3D_MODELS, buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import {
  MODEL3D_BUILTIN_PACKS_BASE, MODEL3D_BUILTIN_PACKS_MANIFEST, isBundledModel3d, isDownloadedPackModel3d, loadModel3dMesh, model3dFolderOf,
  packCards, resetModel3dCaches, searchModels3d,
} from '../src/visualizer/model3d-search.js';
import { createModel3dController } from '../src/visualizer/model3d-controller.js';
import {
  MODEL3D_PACKS_POLL_FAILURES_MAX, MODEL3D_PACKS_POLL_MS, MODEL3D_PACKS_TEXT, createModel3dPacksDrawer, formatPackMb, normalizePackJob, packMetaText,
} from '../src/visualizer/model3d-packs-panel.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeNodeEl, settle } from './helpers/visualizer-fakes.js';

/* Get 3D Packs: the drawer in the 3D Overlays section that lists, downloads
   and removes the 3D model packs, on a fake server and fake timers. No
   network: every request goes through deps.request. */

const BASE = '/api/v1/models3d-packs';
const MB = 1024 * 1024;

const flush = async (rounds = 12) => {
  for (let index = 0; index < rounds; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

function makeEl() {
  return (tag, className, attributes = {}, text) => {
    const node = new FakeNodeEl(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
}

/** Timers run by hand: run() fires every one set so far. */
function fakeTimers() {
  let nextId = 1;
  const timers = new Map();
  const cleared = [];
  return {
    timers,
    cleared,
    setTimeout: (fn, ms) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      cleared.push(id);
      timers.delete(id);
    },
    async run() {
      const due = [...timers.values()];
      timers.clear();
      for (const timer of due) timer.fn();
      await flush();
    },
  };
}

/** A server answering each route ('/catalog', '/status', '/install',
 *  '/cancel', '/remove') through `routes`; every call is kept. */
function fakeServer(routes) {
  const calls = [];
  const request = (path, options = {}) => {
    const call = {
      path, method: options.method || 'GET', body: options.body, signal: options.signal,
    };
    calls.push(call);
    assert.ok(path.startsWith(BASE), path);
    const route = path.slice(BASE.length).replace(/\?.*$/, '');
    return Promise.resolve().then(() => {
      if (!routes[route]) throw new Error(`no route ${route}`);
      return routes[route](call);
    });
  };
  return { calls, request, paths: () => calls.map((call) => `${call.method} ${call.path}`) };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

const IDLE = Object.freeze({
  state: 'idle', packId: '', title: '', phase: '', downloaded: 0, total: 0, percent: 0, error: '',
});
const SHOWCASE = Object.freeze({
  id: 'aaa-showcase',
  folder: 'aaa_showcase',
  title: 'AAA Sculpted Showcase & Talking Heads',
  description: 'Four sculpted figures and talking heads.',
  version: 'e59db6443a1c',
  count: 4,
  bytes: 28856320,
  unpackedBytes: 28855000,
  sha256: 'ab',
  preview: ['Kira Lux'],
  installed: false,
  installedVersion: '',
  updateAvailable: false,
});
const DANCERS = Object.freeze({
  ...SHOWCASE, id: 'dancers', folder: 'dancers', title: 'Dancers', description: 'Rigged dancers.', version: 'v2', count: 1, bytes: 1.5 * MB, installed: true, installedVersion: 'v2',
});
const ROBOTS = Object.freeze({
  ...SHOWCASE, id: 'robots', folder: 'robots', title: 'Robots', description: 'Robots.', version: 'v3', count: 12, bytes: 300 * 1024, installed: true, installedVersion: 'v1', updateAvailable: true,
});

function catalog({
  packs = [SHOWCASE, DANCERS, ROBOTS], installed = null, job = IDLE, offline = false, catalogError = '',
} = {}) {
  const map = installed || Object.fromEntries(packs.filter((pack) => pack.installed).map((pack) => [pack.id, {
    id: pack.id, folder: pack.folder, version: pack.installedVersion, title: pack.title, count: pack.count,
  }]));
  return {
    packs: packs.map((pack) => ({ ...pack })), installed: map, job, offline, catalogError,
  };
}

function drawerRig({ routes = {}, onPacksChanged = null } = {}) {
  const timers = fakeTimers();
  const changes = [];
  const server = fakeServer({
    '/catalog': () => catalog(),
    '/status': () => ({ job: IDLE, installed: {} }),
    ...routes,
  });
  const listeners = [];
  const drawer = createModel3dPacksDrawer({
    el: makeEl(),
    listen: (target, name, fn) => {
      listeners.push([target, name, fn]);
      target.addEventListener(name, fn);
    },
    onPacksChanged: onPacksChanged || ((change) => changes.push(change)),
    deps: { request: server.request, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
  });
  return {
    drawer, server, timers, changes, listeners,
  };
}

const click = (node) => node.dispatchEvent(new Event('click'));
/** A click on `node` inside the card list (its one listener). */
function clickCard(drawer, node) {
  const event = new Event('click');
  Object.defineProperty(event, 'target', { value: node });
  drawer.list.dispatchEvent(event);
}
const cards = (drawer) => drawer.list.children;
const cardOf = (drawer, id) => cards(drawer).find((node) => node.getAttribute('data-pack-id') === id);
const partOf = (card, className) => card.descendants().find((node) => node.className.split(' ').includes(className));
const actionsOf = (card) => card.descendants().filter((node) => node.getAttribute('data-pack-act'));
const actionOf = (card, act) => actionsOf(card).find((node) => node.getAttribute('data-pack-act') === act);

/* ---------------- Helpers ---------------- */

test('3D packs: sizes in MB (pure ASCII), meta lines and jobs are checked', () => {
  assert.equal(formatPackMb(28856320), '27.5');
  assert.equal(formatPackMb(14.2 * MB), '14.2');
  assert.equal(formatPackMb(10), '0.1');
  assert.equal(formatPackMb(0), '0.0');
  assert.equal(formatPackMb('nope'), '0.0');
  assert.equal(packMetaText(4, 28856320), '4 models - 27.5 MB');
  assert.equal(packMetaText(1, 0), '1 model');
  assert.equal(packMetaText(null, 2 * MB), '2.0 MB');
  assert.equal(packMetaText(null, 0), '');
  assert.deepEqual(normalizePackJob(null), IDLE);
  assert.deepEqual(normalizePackJob({ state: 'weird', percent: 400, downloaded: -5, title: '  T ' }), { ...IDLE, percent: 100, title: 'T' });
  assert.equal(normalizePackJob({ state: 'cancelled' }).state, 'cancelled');
  assert.equal(MODEL3D_PACKS_POLL_MS, 400);
});

/* ---------------- Closed: nothing asked ---------------- */

test('3D packs: the drawer starts closed and asks the server nothing until Get 3D Packs is clicked', async () => {
  const { drawer, server, timers } = drawerRig();
  assert.equal(drawer.button.textContent, 'Get 3D Packs');
  assert.equal(drawer.button.className, 'viz-btn viz-clip-go viz-3d-packs-toggle');
  assert.equal(drawer.button.getAttribute('aria-expanded'), 'false');
  assert.equal(drawer.button.getAttribute('type'), 'button');
  assert.equal(drawer.drawer.className, 'viz-3d-packs-drawer');
  assert.equal(drawer.drawer.hidden, true);
  assert.equal(drawer.isOpen(), false);
  await flush();
  assert.deepEqual(server.calls, [], 'no request at start');
  assert.equal(timers.timers.size, 0, 'no timer at start');
  drawer.destroy();
});

/* ---------------- Opening: the catalog ---------------- */

test('3D packs: opening loads the catalog and shows each pack with its count, size, badge and buttons', async () => {
  const gate = deferred();
  const { drawer, server } = drawerRig({ routes: { '/catalog': () => gate.promise } });
  click(drawer.button);
  assert.equal(drawer.isOpen(), true);
  assert.equal(drawer.drawer.hidden, false);
  assert.equal(drawer.button.getAttribute('aria-expanded'), 'true');
  await flush();
  assert.deepEqual(server.paths(), [`GET ${BASE}/catalog`]);
  assert.equal(drawer.status.textContent, 'Loading 3D packs...');
  assert.equal(drawer.status.hidden, false);
  const head = drawer.drawer.children[0];
  assert.equal(head.className, 'viz-3d-packs-head');
  assert.deepEqual(head.children.map((node) => node.textContent), ['3D Model Packs', 'Refresh', 'Close']);
  gate.resolve(catalog());
  await flush();
  assert.equal(drawer.status.hidden, true, 'loaded: no note');
  assert.equal(drawer.list.className, 'viz-3d-packs-list');
  assert.equal(drawer.list.hidden, false);
  assert.deepEqual(cards(drawer).map((node) => node.getAttribute('data-pack-id')), ['aaa-showcase', 'dancers', 'robots']);
  for (const node of cards(drawer)) assert.equal(node.className, 'viz-3d-pack-card');

  const showcase = cardOf(drawer, 'aaa-showcase');
  assert.equal(partOf(showcase, 'viz-3d-pack-title').textContent, 'AAA Sculpted Showcase & Talking Heads');
  assert.equal(partOf(showcase, 'viz-3d-pack-meta').textContent, '4 models - 27.5 MB');
  assert.equal(partOf(showcase, 'viz-3d-pack-desc').textContent, 'Four sculpted figures and talking heads.');
  assert.equal(partOf(showcase, 'viz-3d-pack-badge'), undefined, 'not installed: no badge');
  assert.deepEqual(actionsOf(showcase).map((node) => [node.getAttribute('data-pack-act'), node.textContent, node.disabled]), [['install', 'Download', false]]);

  const dancers = cardOf(drawer, 'dancers');
  assert.equal(partOf(dancers, 'viz-3d-pack-badge').textContent, 'Installed');
  assert.equal(partOf(dancers, 'viz-3d-pack-meta').textContent, '1 model - 1.5 MB');
  assert.deepEqual(actionsOf(dancers).map((node) => node.textContent), ['Remove']);

  const robots = cardOf(drawer, 'robots');
  assert.equal(partOf(robots, 'viz-3d-pack-badge').textContent, 'Update available');
  assert.equal(partOf(robots, 'viz-3d-pack-meta').textContent, '12 models - 0.3 MB');
  assert.deepEqual(actionsOf(robots).map((node) => node.textContent), ['Update', 'Remove']);

  // Close, then open again: asked again. Refresh asks GitHub afresh.
  click(drawer.closeButton);
  assert.equal(drawer.drawer.hidden, true);
  assert.equal(drawer.button.getAttribute('aria-expanded'), 'false');
  click(drawer.button);
  await flush();
  click(drawer.refreshButton);
  await flush();
  assert.deepEqual(server.paths(), [`GET ${BASE}/catalog`, `GET ${BASE}/catalog`, `GET ${BASE}/catalog?refresh=1`]);
  assert.ok(server.calls.every((call) => call.body === undefined), 'GET carries no body');
  drawer.destroy();
});

test('3D packs: offline, the installed packs are still listed (array or map format) so they can be removed', async () => {
  const { drawer, server, changes } = drawerRig({
    routes: {
      '/catalog': () => ({
        packs: [],
        offline: true,
        catalogError: 'GitHub could not be reached.',
        job: IDLE,
        // Real backend sends `installed` as a list of objects and `removed` as the pack id string.
        installed: [{ id: 'dancers', folder: 'dancers', title: 'Dancers', version: 'v2', count: 3 }],
      }),
      '/remove': () => ({ removed: 'dancers', installed: [] }),
    },
  });
  await drawer.open();
  await flush();
  assert.equal(drawer.status.textContent, 'Could not reach GitHub for the 3D pack catalog.');
  assert.equal(drawer.status.hidden, false);
  assert.match(drawer.status.className, /viz-3d-packs-error/);
  assert.equal(cards(drawer).length, 1);
  const dancers = cardOf(drawer, 'dancers');
  assert.equal(partOf(dancers, 'viz-3d-pack-badge').textContent, 'Installed');
  assert.equal(partOf(dancers, 'viz-3d-pack-meta').textContent, '3 models');
  assert.deepEqual(actionsOf(dancers).map((node) => node.textContent), ['Remove'], 'no Update or Download offline');
  clickCard(drawer, actionOf(dancers, 'remove'));
  await flush();
  assert.deepEqual(changes, [{ action: 'removed', packId: 'dancers', folder: 'dancers' }]);
  assert.ok(server.paths().includes(`POST ${BASE}/remove`));

  // A catalog error says the same; a failed request to the app says to retry.
  const second = drawerRig({ routes: { '/catalog': () => catalog({ packs: [SHOWCASE], catalogError: 'HTTP 503' }) } });
  await second.drawer.open();
  assert.equal(second.drawer.status.textContent, MODEL3D_PACKS_TEXT.offline);
  assert.equal(cards(second.drawer).length, 1, 'a cached catalog still lists');
  second.drawer.destroy();
  const third = drawerRig({ routes: { '/catalog': () => { throw new Error('server down'); } } });
  await third.drawer.open();
  assert.equal(third.drawer.status.textContent, 'The 3D pack catalog could not be loaded. Try Refresh.');
  assert.equal(third.drawer.list.hidden, true);
  third.drawer.destroy();
  drawer.destroy();
});

/* ---------------- Downloading ---------------- */

test('3D packs: Download posts install, shows live progress through each phase, reports the install once and stops polling', async () => {
  const steps = [
    { state: 'running', phase: 'downloading', downloaded: 14.2 * MB, total: 28856320, percent: 52 },
    { state: 'running', phase: 'downloading', downloaded: 3 * MB, total: 0, percent: 0 },
    { state: 'running', phase: 'verifying', downloaded: 28856320, total: 28856320, percent: 100 },
    { state: 'running', phase: 'extracting', downloaded: 28856320, total: 28856320, percent: 100 },
    { state: 'done', phase: '', downloaded: 28856320, total: 28856320, percent: 100 },
  ].map((step) => ({ ...IDLE, packId: 'aaa-showcase', title: SHOWCASE.title, ...step }));
  let installedNow = false;
  const { drawer, server, timers, changes } = drawerRig({
    routes: {
      '/catalog': () => catalog({ packs: [{ ...SHOWCASE, installed: installedNow, installedVersion: installedNow ? SHOWCASE.version : '' }, DANCERS] }),
      '/install': () => ({ job: { ...IDLE, state: 'running', packId: 'aaa-showcase', title: SHOWCASE.title } }),
      '/status': () => {
        const job = steps.shift();
        if (job.state === 'done') installedNow = true;
        return { job, installed: {} };
      },
    },
  });
  await drawer.open();
  const download = actionOf(cardOf(drawer, 'aaa-showcase'), 'install');
  assert.equal(download.textContent, 'Download');
  clickCard(drawer, download);
  await flush();
  const install = server.calls.find((call) => call.path === `${BASE}/install`);
  assert.equal(install.method, 'POST');
  assert.deepEqual(install.body, { id: 'aaa-showcase' });

  // Running: the bar and Cancel show; every pack button waits.
  const jobBox = drawer.drawer.children.find((node) => node.className === 'viz-3d-packs-job');
  assert.equal(jobBox.hidden, false);
  assert.equal(drawer.progress.className, 'viz-3d-packs-progress');
  assert.equal(drawer.fill.className, 'viz-3d-packs-progress-fill');
  assert.equal(drawer.jobText.textContent, `Preparing ${SHOWCASE.title}...`);
  assert.equal(drawer.cancelButton.textContent, 'Cancel');
  assert.equal(drawer.cancelButton.disabled, false);
  for (const node of cards(drawer).flatMap(actionsOf)) assert.equal(node.disabled, true, `${node.textContent} waits`);
  assert.equal(timers.timers.size, 1);
  assert.deepEqual([...timers.timers.values()].map((timer) => timer.ms), [400]);

  await timers.run();
  assert.equal(drawer.jobText.textContent, `Downloading ${SHOWCASE.title}: 14.2 / 27.5 MB (52%)`);
  assert.equal(drawer.fill.style.width, '52%');
  assert.equal(drawer.progress.getAttribute('aria-valuenow'), '52');
  await timers.run();
  assert.equal(drawer.jobText.textContent, `Downloading ${SHOWCASE.title}: 3.0 MB`, 'total unknown: MB so far');
  await timers.run();
  assert.equal(drawer.jobText.textContent, `Verifying ${SHOWCASE.title}...`);
  await timers.run();
  assert.equal(drawer.jobText.textContent, `Extracting ${SHOWCASE.title}...`);
  assert.equal(changes.length, 0, 'nothing reported before the end');
  await timers.run();

  assert.deepEqual(changes, [{ action: 'installed', packId: 'aaa-showcase', folder: 'aaa_showcase' }]);
  assert.equal(drawer.message.textContent, `Installed ${SHOWCASE.title}. Ready in Built-in.`);
  assert.equal(drawer.message.hidden, false);
  assert.equal(jobBox.hidden, true, 'the bar goes');
  assert.equal(timers.timers.size, 0, 'polling stopped');
  assert.equal(drawer.polling, false);
  assert.equal(server.calls.filter((call) => call.path === `${BASE}/status`).length, 5);
  assert.equal(server.calls.filter((call) => call.path === `${BASE}/catalog`).length, 2, 'the list is read again');
  const showcase = cardOf(drawer, 'aaa-showcase');
  assert.equal(partOf(showcase, 'viz-3d-pack-badge').textContent, 'Installed');
  assert.deepEqual(actionsOf(showcase).map((node) => [node.textContent, node.disabled]), [['Remove', false]]);

  // Opening again later (the finished job still on the server) reports nothing more.
  drawer.close();
  await drawer.open();
  await flush();
  assert.equal(changes.length, 1);
  assert.equal(timers.timers.size, 0);
  drawer.destroy();
});

test('3D packs: a download already running when the drawer opens is followed to its end', async () => {
  const running = { ...IDLE, state: 'running', packId: 'robots', title: 'Robots', phase: 'downloading', downloaded: MB, total: 2 * MB, percent: 50 };
  const { drawer, timers, changes } = drawerRig({
    routes: {
      '/catalog': () => catalog({ job: running }),
      '/status': () => ({ job: { ...running, state: 'error', error: 'The pack file did not match its checksum.' }, installed: {} }),
    },
  });
  await drawer.open();
  assert.equal(drawer.jobText.textContent, 'Downloading Robots: 1.0 / 2.0 MB (50%)');
  assert.equal(timers.timers.size, 1);
  await timers.run();
  assert.equal(drawer.message.textContent, 'The pack file did not match its checksum.');
  assert.match(drawer.message.className, /viz-3d-packs-error/);
  assert.deepEqual(changes, [], 'a failed download changes nothing');
  assert.equal(timers.timers.size, 0);
  // The buttons are back.
  assert.ok(cards(drawer).flatMap(actionsOf).every((node) => node.disabled === false));
  drawer.destroy();
});

test('3D packs: Cancel posts cancel, says "Download canceled." and stops polling', async () => {
  const running = { ...IDLE, state: 'running', packId: 'aaa-showcase', title: SHOWCASE.title, phase: 'downloading', downloaded: MB, total: 28856320, percent: 4 };
  const { drawer, server, timers, changes } = drawerRig({
    routes: {
      '/install': () => ({ job: running }),
      '/status': () => ({ job: running, installed: {} }),
      '/cancel': () => ({ job: { ...running, state: 'cancelled', phase: '' } }),
    },
  });
  await drawer.open();
  await drawer.install('aaa-showcase');
  await timers.run();
  assert.equal(timers.timers.size, 1, 'still polling while it runs');
  click(drawer.cancelButton);
  assert.equal(drawer.cancelButton.disabled, true, 'pressed once');
  await flush();
  const cancel = server.calls.find((call) => call.path === `${BASE}/cancel`);
  assert.equal(cancel.method, 'POST');
  assert.deepEqual(cancel.body, {});
  assert.equal(drawer.message.textContent, 'Download canceled.');
  assert.equal(drawer.job.state, 'cancelled');
  assert.equal(timers.timers.size, 0, 'polling stopped');
  assert.deepEqual(changes, []);
  assert.equal(drawer.message.textContent.includes('cancelled'), false, 'American spelling');

  // A cancel the server is still finishing: the next status says it.
  let stopped = false;
  const later = drawerRig({
    routes: {
      '/install': () => ({ job: running }),
      '/status': () => ({ job: stopped ? { ...running, state: 'cancelled' } : running, installed: {} }),
      '/cancel': () => { stopped = true; return { job: running }; },
    },
  });
  await later.drawer.open();
  await later.drawer.install('aaa-showcase');
  await later.drawer.cancel();
  assert.equal(later.timers.timers.size, 1);
  await later.timers.run();
  assert.equal(later.drawer.message.textContent, 'Download canceled.');
  assert.equal(later.timers.timers.size, 0);
  later.drawer.destroy();
  drawer.destroy();
});

test('3D packs: an install the server refuses shows its message; a status that keeps failing stops polling', async () => {
  const { drawer, timers } = drawerRig({
    routes: {
      '/install': () => { throw Object.assign(new Error('Another 3D pack is downloading.'), { name: 'ControlApiError' }); },
    },
  });
  await drawer.open();
  await drawer.install('aaa-showcase');
  assert.equal(drawer.message.textContent, 'Another 3D pack is downloading.');
  assert.equal(timers.timers.size, 0);
  assert.ok(cards(drawer).flatMap(actionsOf).every((node) => node.disabled === false));
  drawer.destroy();

  const running = { ...IDLE, state: 'running', packId: 'dancers', title: 'Dancers', phase: 'downloading' };
  const lost = drawerRig({
    routes: {
      '/install': () => ({ job: running }),
      '/status': () => { throw new Error('offline'); },
    },
  });
  await lost.drawer.open();
  await lost.drawer.install('dancers');
  for (let index = 0; index < MODEL3D_PACKS_POLL_FAILURES_MAX; index += 1) await lost.timers.run();
  assert.equal(lost.timers.timers.size, 0, 'gave up');
  assert.equal(lost.drawer.message.textContent, MODEL3D_PACKS_TEXT.lost);
  assert.equal(lost.drawer.job.state, 'idle');
  lost.drawer.destroy();
});

/* ---------------- Removing ---------------- */

test('3D packs: Remove posts remove, reports the removal and reads the list again', async () => {
  let gone = false;
  const { drawer, server, changes } = drawerRig({
    routes: {
      '/catalog': () => catalog({ packs: [SHOWCASE, gone ? { ...DANCERS, installed: false, installedVersion: '' } : DANCERS] }),
      '/remove': () => { gone = true; return { removed: 'dancers', installed: [] }; },
    },
  });
  await drawer.open();
  const remove = actionOf(cardOf(drawer, 'dancers'), 'remove');
  assert.equal(remove.textContent, 'Remove');
  clickCard(drawer, remove);
  for (const node of cards(drawer).flatMap(actionsOf)) assert.equal(node.disabled, true, 'all wait while it goes');
  await flush();
  const call = server.calls.find((entry) => entry.path === `${BASE}/remove`);
  assert.equal(call.method, 'POST');
  assert.deepEqual(call.body, { id: 'dancers' });
  assert.deepEqual(changes, [{ action: 'removed', packId: 'dancers', folder: 'dancers' }]);
  assert.equal(drawer.message.textContent, 'Removed Dancers from Built-in.');
  assert.equal(server.calls.filter((entry) => entry.path === `${BASE}/catalog`).length, 2);
  const dancers = cardOf(drawer, 'dancers');
  assert.equal(partOf(dancers, 'viz-3d-pack-badge'), undefined);
  assert.deepEqual(actionsOf(dancers).map((node) => [node.textContent, node.disabled]), [['Download', false]]);

  // Nothing removed: said, and nothing reported.
  const none = drawerRig({ routes: { '/remove': () => ({ removed: false, installed: {} }) } });
  await none.drawer.open();
  await none.drawer.remove('dancers');
  assert.equal(none.drawer.message.textContent, 'Dancers was not installed.');
  assert.deepEqual(none.changes, []);
  none.drawer.destroy();
  drawer.destroy();
});

/* ---------------- destroy ---------------- */

test('3D packs: destroy stops the poll timer and aborts the requests in flight', async () => {
  const gate = deferred();
  const running = { ...IDLE, state: 'running', packId: 'aaa-showcase', phase: 'downloading' };
  let catalogs = 0;
  const { drawer, server, timers, changes } = drawerRig({
    routes: {
      '/catalog': () => {
        catalogs += 1;
        return catalogs === 1 ? catalog() : gate.promise;
      },
      '/install': () => ({ job: running }),
    },
  });
  await drawer.open();
  await drawer.install('aaa-showcase');
  assert.equal(timers.timers.size, 1);
  drawer.refresh();
  await flush();
  const pendingCatalog = server.calls.at(-1);
  assert.equal(pendingCatalog.path, `${BASE}/catalog?refresh=1`);
  assert.equal(pendingCatalog.signal.aborted, false);
  drawer.destroy();
  assert.equal(timers.timers.size, 0, 'timer cleared');
  assert.equal(pendingCatalog.signal.aborted, true, 'catalog request aborted');
  gate.resolve(catalog());
  await flush();
  const before = server.calls.length;
  click(drawer.button);
  await flush();
  assert.equal(server.calls.length, before, 'nothing asked after destroy');
  assert.deepEqual(changes, []);
});

/* ---------------- With the 3D controller ---------------- */

function panelMakers() {
  const el = makeEl();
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
  return { el, selectField, checkField };
}

const SHOWCASE_MODELS = { models: [{ file: 'aaa_showcase/kira.glb' }, { file: 'aaa_showcase/head.glb' }] };

/** A controller (on, My 3D Folder only by default) whose Built-in packs hold
 *  the showcase pack once `installed` is true. */
function controllerRig({ settings = {}, routes = {} } = {}) {
  const { el, selectField, checkField } = panelMakers();
  const timers = fakeTimers();
  const state = { installed: false };
  const searches = [];
  const running = { ...IDLE, state: 'running', packId: 'aaa-showcase', title: SHOWCASE.title, phase: 'downloading' };
  const server = fakeServer({
    '/catalog': () => catalog({ packs: [{ ...SHOWCASE, installed: state.installed }] }),
    '/install': () => ({ job: running }),
    '/status': () => {
      state.installed = true;
      return { job: { ...running, state: 'done' }, installed: [{ id: 'aaa-showcase', folder: 'aaa_showcase', version: SHOWCASE.version, title: SHOWCASE.title, count: 2 }] };
    },
    '/remove': () => {
      state.installed = false;
      return { removed: 'aaa-showcase', installed: [] };
    },
    ...routes,
  });
  const saved = {};
  const flow = createModel3dController({
    el,
    selectField,
    checkField,
    section: { body: new FakeNodeEl('div') },
    stage: new FakeNodeEl('div'),
    listen: (target, name, fn) => target.addEventListener(name, fn),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dSources: ['user-pack'], ...settings }),
    saveSettings: (partial) => Object.assign(saved, partial),
    random: seededRandom(3),
    clock: () => 0,
    deps: {
      searchModels3d: async (options) => {
        searches.push(options);
        const downloaded = options.sources.includes('builtin') && state.installed ? packCards(SHOWCASE_MODELS, 'builtin-pack') : [];
        const forms = options.sources.includes('builtin') ? BUILTIN_3D_MODELS.slice(0, 2) : [];
        if (options.sources.includes('builtin')) options.onBuiltinTotal?.(downloaded.length + forms.length);
        if (options.sources.includes('user-pack')) options.onUserPackTotal?.(0);
        return [...downloaded, ...forms];
      },
      loadModel3dMesh: async () => buildBuiltinMesh('builtin:torus_knot'),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, setMesh() {}, setArtworkUrl() {}, resize() {}, draw() { return true; }, contextLost() {}, restore() {}, destroy() {},
      }),
      packsDeps: { request: server.request, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
    },
  });
  return {
    flow, server, timers, state, searches, saved,
  };
}

test('3D packs in the panel: Get 3D Packs sits beside Open, its drawer right under that row, closed and quiet', async () => {
  const { flow, server } = controllerRig();
  const { panel } = flow;
  assert.equal(panel.packsButton, flow.packsDrawer.button);
  assert.equal(panel.packsDrawer, flow.packsDrawer.drawer);
  const row = panel.openRow.children;
  assert.equal(row.indexOf(panel.packsButton), row.indexOf(panel.openButton) + 1, 'right after Open');
  const inside = panel.searchBox.children;
  assert.equal(inside.indexOf(panel.packsDrawer), inside.indexOf(panel.openRow) + 1, 'right under the Open row');
  assert.equal(panel.packsDrawer.hidden, true);
  assert.equal(panel.sourceButtons.length, 5, 'the five Search in pills');
  await flow.search('');
  flow.tick({ time: 1 });
  await flush();
  assert.deepEqual(server.calls, [], 'searching and playing ask nothing of the packs');
  flow.destroy();
});

test('3D packs in the panel: installing with Built-in off turns Built-in on, updates Built-in (N), and shows the pack folder', async () => {
  const { flow, timers, searches, saved } = controllerRig();
  const builtinPill = () => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === 'builtin');
  assert.deepEqual(flow.sources, ['user-pack']);
  assert.equal(builtinPill().textContent, 'Built-in');
  click(flow.panel.packsButton);
  await flush();
  assert.equal(flow.panel.packsDrawer.hidden, false);
  const before = searches.length;
  await flow.packsDrawer.install('aaa-showcase');
  await timers.run();
  await settle(() => flow.userPackFolders.length > 0);
  assert.deepEqual(flow.sources, ['builtin', 'user-pack'], 'Built-in turned on');
  assert.deepEqual(saved.visualizer3dSources, ['builtin', 'user-pack'], 'and saved');
  assert.ok(searches.length > before, 'searched again');
  assert.ok(searches.at(-1).sources.includes('builtin'));
  assert.equal(flow.builtinTotal, 4);
  assert.equal(builtinPill().textContent, 'Built-in (4)');
  assert.equal(flow.userPackFolder, '', 'All folders');
  assert.deepEqual(flow.userPackFolders.map((folder) => [folder.id, folder.label, folder.count]), [
    ['aaa_showcase', 'Aaa Showcase', 2],
    ['__root__', 'Starter Built-ins', 2],
  ]);
  assert.equal(flow.panel.foldersField.hidden, false, 'the Folders pill shows');
  assert.equal(flow.results.filter(isDownloadedPackModel3d).length, 2);
  flow.destroy();
});

test('3D packs in the panel: with Built-in on, installing and removing refresh Built-in (N) and Folders', async () => {
  const { flow, timers, searches } = controllerRig({ settings: { visualizer3dSources: ['builtin'] } });
  const builtinPill = () => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === 'builtin');
  await flow.search('');
  assert.equal(flow.builtinTotal, 2);
  assert.equal(builtinPill().textContent, 'Built-in (2)');
  assert.equal(flow.panel.foldersField.hidden, true, 'no downloaded packs yet');
  await flow.packsDrawer.open();
  const before = searches.length;
  await flow.packsDrawer.install('aaa-showcase');
  await timers.run();
  await settle(() => flow.builtinTotal === 4);
  assert.equal(searches.length, before + 1, 'one new search');
  assert.deepEqual(flow.sources, ['builtin']);
  assert.equal(builtinPill().textContent, 'Built-in (4)');
  flow.setUserPackFolder('aaa_showcase');
  assert.equal(flow.userPackFolder, 'aaa_showcase');
  assert.equal(flow.results.length, 2);
  assert.ok(flow.results.every(isDownloadedPackModel3d));
  await flow.packsDrawer.remove('aaa-showcase');
  await settle(() => flow.builtinTotal === 2);
  assert.equal(builtinPill().textContent, 'Built-in (2)');
  assert.equal(flow.userPackFolder, '', 'the removed folder is no longer chosen');
  assert.deepEqual(flow.userPackFolders, []);
  assert.equal(flow.results.some(isDownloadedPackModel3d), false);
  flow.destroy();
});

test('3D packs in the panel: while the overlays are off a change only drops the old listing', async () => {
  const { flow, timers, searches } = controllerRig({ settings: { visualizer3dOn: false, visualizer3dSources: ['builtin'] } });
  await flow.packsDrawer.open();
  await flow.packsDrawer.install('aaa-showcase');
  await timers.run();
  await flush();
  assert.equal(searches.length, 0, 'nothing searched while off');
  assert.equal(flow.builtinTotal, null, 'read afresh when next asked');
  flow.destroy();
});

test('3D packs in Built-in search: bpack cards load from /api/v1/models3d-packs/files/, count in onBuiltinTotal, and survive Saved/Hidden', async () => {
  resetModel3dCaches();
  const glbBytes = (() => {
    const json = JSON.stringify({ asset: { version: '2.0' } });
    const padded = json + ' '.repeat((4 - (json.length % 4)) % 4);
    const jsonBuf = new TextEncoder().encode(padded);
    const out = new ArrayBuffer(12 + 8 + jsonBuf.byteLength);
    const view = new DataView(out);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, jsonBuf.byteLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    new Uint8Array(out, 20).set(jsonBuf);
    return out;
  })();
  const asked = [];
  const deps = {
    getLocalJson: async () => ({ version: 1, models: [{ file: 'starter.glb', title: 'Starter', animated: true }] }),
    getUserPackJson: async (url) => {
      asked.push(url);
      if (url === MODEL3D_BUILTIN_PACKS_MANIFEST) {
        return {
          version: 1,
          models: [
            { id: 'user3d:aaa_showcase/demon_skull.glb', title: 'Demon Skull', file: 'aaa_showcase/demon_skull.glb', tags: ['horror'], animated: true, rig: 'mixamo' },
          ],
        };
      }
      return { version: 1, models: [] };
    },
    getUserPackArrayBuffer: async (url) => {
      asked.push(url);
      return glbBytes;
    },
  };
  const totals = [];
  const cards = await searchModels3d({ sources: ['builtin'], query: '', deps, onBuiltinTotal: (n) => totals.push(n) });
  assert.deepEqual(asked, [MODEL3D_BUILTIN_PACKS_MANIFEST]);
  assert.deepEqual(totals, [1 + 1 + BUILTIN_3D_MODELS.length]);
  const packCard = cards.find(isDownloadedPackModel3d);
  assert.ok(packCard);
  assert.equal(packCard.id, 'bpack:aaa_showcase/demon_skull.glb');
  assert.equal(packCard.source, 'builtin');
  assert.equal(packCard.folder, 'aaa_showcase');
  assert.equal(isBundledModel3d(packCard), false);
  assert.equal(model3dFolderOf(packCard), 'aaa_showcase');
  // Searching by folder name finds it, while onBuiltinTotal still reports full total before query filtering.
  const narrowed = await searchModels3d({ sources: ['builtin'], query: 'showcase', deps, onBuiltinTotal: (n) => totals.push(n) });
  assert.deepEqual(narrowed.map((c) => c.id), ['bpack:aaa_showcase/demon_skull.glb']);
  assert.equal(totals.at(-1), 1 + 1 + BUILTIN_3D_MODELS.length);
  // Saved / Hidden normalization keeps bpack cards intact and loadable via /api/v1/models3d-packs/files/.
  const normalized = normalizeVisualizerExtras({
    visualizer3dSaved: [packCard],
    visualizer3dHidden: [packCard.id],
  });
  assert.equal(normalized.visualizer3dSaved.length, 1);
  assert.equal(normalized.visualizer3dSaved[0].id, 'bpack:aaa_showcase/demon_skull.glb');
  assert.equal(normalized.visualizer3dSaved[0].format, 'glb');
  assert.equal(isDownloadedPackModel3d(normalized.visualizer3dSaved[0]), true);
  assert.equal(model3dFolderOf(normalized.visualizer3dSaved[0]), 'aaa_showcase');
  assert.deepEqual(normalized.visualizer3dHidden, ['bpack:aaa_showcase/demon_skull.glb']);
  // Loading hits /api/v1/models3d-packs/files/<path> (not /api/v1/models3d/).
  await assert.rejects(loadModel3dMesh(normalized.visualizer3dSaved[0], { deps }), /no geometry|no mesh|triangles|vertices|empty/i);
  assert.equal(asked.at(-1), `${MODEL3D_BUILTIN_PACKS_BASE}aaa_showcase/demon_skull.glb`);
});

test('3D packs in the panel: the controller\'s destroy ends the drawer\'s timer and requests', async () => {
  const gate = deferred();
  let catalogs = 0;
  const { flow, timers, server } = controllerRig({
    routes: {
      '/catalog': () => {
        catalogs += 1;
        return catalogs === 1 ? catalog() : gate.promise;
      },
      '/status': () => gate.promise,
    },
  });
  await flow.packsDrawer.open();
  await flow.packsDrawer.install('aaa-showcase');
  assert.equal(timers.timers.size, 1);
  flow.packsDrawer.refresh();
  await flush();
  const pending = server.calls.at(-1);
  flow.destroy();
  assert.equal(timers.timers.size, 0, 'timer cleared');
  assert.equal(pending.signal.aborted, true, 'request aborted');
  gate.resolve(catalog());
  await flush();
});

/* ---------------- Text ---------------- */

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (typeof value === 'function') {
    try { strings(value('X', '1.0', '2.0', 50), out); } catch (_) {}
  } else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, out);
  return out;
}

test('3D packs: American spelling and plain ASCII in the drawer\'s text, module and styles', () => {
  const words = strings(MODEL3D_PACKS_TEXT);
  assert.ok(words.length > 30);
  for (const word of words) {
    assert.doesNotMatch(word, /colour|centre|catalogue|cancelled|cancelling|favourite|grey|licence|behaviour/i, word);
    assert.doesNotMatch(word, /[^\x00-\x7f]/, word);
  }
  assert.equal(MODEL3D_PACKS_TEXT.canceled, 'Download canceled.');
  assert.match(MODEL3D_PACKS_TEXT.offline, /catalog\./);
  for (const file of ['src/visualizer/model3d-packs-panel.js', 'src/visualizer/visualizer.css', 'tests/visualizer-model3d-packs.test.js']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'latin1');
    assert.doesNotMatch(source, /[^\x00-\x7f]/, `${file} is ASCII`);
  }
  const css = readFileSync(new URL('../src/visualizer/visualizer.css', import.meta.url), 'latin1');
  for (const rule of ['.viz-3d-packs-drawer', '.viz-3d-packs-head', '.viz-3d-packs-list', '.viz-3d-pack-card', '.viz-3d-pack-meta', '.viz-3d-pack-badge', '.viz-3d-packs-progress', '.viz-3d-packs-progress-fill', '.viz-3d-packs-status']) {
    assert.ok(css.includes(`${rule} {`), rule);
  }
  assert.match(css, /\.viz-3d-packs-list \{[^}]*max-height: 280px;[^}]*overflow-x: hidden;[^}]*overflow-y: auto;/);
});
