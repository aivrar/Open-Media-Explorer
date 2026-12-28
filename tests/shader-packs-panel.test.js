import { readSettingsSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { createShaderPacksDrawer, bindShaderPackSettings } from '../src/visualizer/shader-packs-panel.js';
import { captureShowSettings, showSettingsPatch, encodeShowCode, decodeShowCode } from '../src/visualizer/shows.js';
import { createClockHarness } from './helpers/signal-harness.js';
import { FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle } from './helpers/visualizer-fakes.js';

const pack = { id: 'space', folder: 'space', title: 'Space', version: '2', bytes: 1048576, count: 1, preview: ['Solar Prominence'] };
const scene = {
  id: 'shader_0123456789abcdef0123456789abcdef', packTitle: 'Space', packId: 'space',
  title: 'Solar Prominence', collection: 'Astronomy', url: '/api/v1/shaders-packs/files/space/sun.glsl',
};
const source = '#version 300 es\nprecision highp float;\nuniform float uTime;\nout vec4 color;\nvoid main(){color=vec4(uTime);}';
const personal = { ...scene, title: 'My Study', packId: '', packTitle: 'My Shaders', id: 'shader_personal', url: '/api/v1/shaders/files/my.glsl' };
const click = (node) => node.dispatchEvent(new Event('click'));
const el = (tag, cls, attrs = {}, text) => {
  const node = new FakeNodeEl(tag);
  node.className = cls;
  if (text) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
};
const listen = (node, type, fn) => node.addEventListener(type, fn);
function server() {
  let installed = [];
  let job = { state: 'idle' };
  const calls = [];
  const api = {
    calls, offline: false, running: false,
    async request(path, options) {
      calls.push(path);
      if (path === '/api/v1/shaders/manifest') return { shaders: [personal] };
      if (path === scene.url || path === personal.url) {
        assert.equal(options.responseType, 'text');
        return source;
      }
      assert.ok(path.startsWith('/api/v1/shaders-packs/'));
      if (path.endsWith('/manifest')) return { shaders: installed.length ? [scene] : [] };
      if (path.endsWith('/install')) {
        assert.deepEqual(options.body, { id: pack.id });
        job = { state: api.running ? 'running' : 'done', title: pack.title, packId: pack.id };
        if (!api.running) installed = [{ ...pack, version: '1' }];
        return { job };
      }
      if (path.endsWith('/cancel')) {
        assert.deepEqual(options.body, {});
        job = { state: 'cancelled' };
        return { job };
      }
      if (path.endsWith('/remove')) {
        installed = [];
        return { installed, removed: pack.id };
      }
      return { packs: api.offline ? [] : [{ ...pack, updateAvailable: installed.length > 0 }], job, installed, offline: api.offline };
    },
  };
  return api;
}

test('shared drawer shows counts, sizes, previews, updates, cancellation and offline removal', async (t) => {
  const api = server();
  const changes = [];
  const drawer = createShaderPacksDrawer({ el, listen, deps: api, onPacksChanged: (c) => changes.push(c.action) });
  t.after(() => drawer.destroy());
  assert.equal(drawer.button.textContent, 'Get Shader Packs');
  assert.equal(api.calls.length, 0);
  await drawer.open();
  const labels = () => drawer.list.descendants().map((node) => node.textContent).join(' ');
  assert.match(labels(), /1 shader - 1.0 MB.*Solar Prominence.*Install/);
  api.running = true;
  await drawer.install(pack.id);
  assert.ok(drawer.polling);
  await drawer.cancel();
  assert.equal(drawer.polling, false);
  api.running = false;
  await drawer.install(pack.id);
  await settle(() => labels().includes('Update'));
  assert.match(labels(), /Update.*Remove/);
  api.offline = true;
  await drawer.refresh();
  assert.match(drawer.status.textContent, /GitHub/);
  assert.match(labels(), /Remove/);
  await drawer.remove(pack.id);
  assert.deepEqual(changes, ['installed', 'removed']);
});

test('Settings counts are local and the manager opens in Storage before the Visualizer loads', async (t) => {
  const api = server();
  await api.request('/api/v1/shaders-packs/install', { body: { id: pack.id } });
  const root = new FakeNodeEl();
  const stop = bindShaderPackSettings(root, fakeDocWithElements().doc, api.request);
  t.after(stop);
  const summary = root.querySelector('[data-shader-count]');
  await settle(() => summary.textContent);
  assert.equal(summary.textContent, '1 pack, 1 shader installed');
  assert.ok(!api.calls.some((path) => path.includes('catalog')));
  const [button] = root.querySelector('[data-shader-actions]').children;
  assert.equal(button.textContent, 'Manage Shader Packs');
  click(button);
  const slot = root.querySelector('[data-shader-manager]');
  await settle(() => slot.descendants().some((item) => item.textContent === 'Update'));
  assert.equal(slot.children[0].hidden, false);
  assert.ok(slot.descendants().some((item) => item.textContent === 'Update'));
  const settings = readSettingsSourceSync();
  assert.match(settings, /<h3>Storage<\/h3>[\s\S]*Shader Packs[\s\S]*data-shader-manager/);
  assert.match(settings, /stopShaderPacks\(\)/);
});

test('Show settings remember just the shader ID and leave built-in choices alone', () => {
  const saved = captureShowSettings({ visualizerScene: scene.id, visualizerShuffle: true });
  const decoded = decodeShowCode(encodeShowCode({ name: 'Orbit', settings: saved }));
  assert.equal(showSettingsPatch(decoded.settings).visualizerScene, scene.id);
  assert.equal(showSettingsPatch({ visualizerScene: 'https://invalid' }).visualizerScene, undefined);
  assert.equal(showSettingsPatch(captureShowSettings({ visualizerScene: 'plasma' })).visualizerScene, undefined);
});

function mount(api, settings = {}) {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 800, height: 450 });
  const win = fakeResizeObserverWin(fakeMotion(false));
  const source = { isPlaying: () => false, isAudible: () => true, getAnalyser: () => null, getVolume: () => 1, release() {} };
  const signal = createAudioSignal({ source, doc, ...h.io });
  let current = normalizeSettings({ visualizerNoticeSeen: true, visualizerShuffleCost: 'heavy', ...settings });
  const listeners = new Set();
  const session = mountVisualizer(new FakeNodeEl(), {
    signal, doc, win, loopOptions: h.io, shaderRequest: api.request,
    getSettings: () => current,
    saveSettings(partial) {
      current = normalizeSettings({ ...current, ...partial });
      for (const fn of listeners) fn(current);
    },
    subscribeSettings(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }), flashLedger: createFlashLedger(),
  });
  return {
    session, saved: () => current,
    async until(done) {
      for (let i = 0; i < 120; i += 1) {
        if (await settle(done, 10)) return;
        h.run(50);
      }
      assert.fail('Scene did not finish loading');
    },
  };
}

test('live installs reach the mounted tab, search, shuffle, HUD star, restart and removal fallback', async (t) => {
  const api = server();
  const first = mount(api);
  const { session } = first;
  t.after(() => session.destroy());
  const secondDrawer = createShaderPacksDrawer({ el, listen, settings: true, deps: api });
  t.after(() => secondDrawer.destroy());
  await first.until(() => session.switcher.current === 'plasma' && session.sceneList.options.has(personal.id));
  assert.ok(!session.sceneList.options.has(scene.id));
  await secondDrawer.install(pack.id);
  await first.until(() => session.sceneList.options.has(scene.id));
  const list = session.sceneList;
  list.openList();
  click(list.packsOnly);
  assert.deepEqual(new Set(list.shown), new Set([scene.id, personal.id]));
  list.search.value = 'astronomy space';
  list.search.dispatchEvent(new Event('input'));
  assert.deepEqual(list.shown, [scene.id]);
  assert.ok(session.shuffle.poolOf().includes(scene.id));
  list.pick(scene.id);
  await first.until(() => session.switcher.current === scene.id);
  click(session.hud.buttons.star);
  assert.ok(first.saved().visualizerFavourites.some((fav) => fav.startsWith(scene.id)));
  assert.equal(first.saved().visualizerScene, scene.id);
  session.destroy();
  const again = mount(api, first.saved());
  t.after(() => again.session.destroy());
  await again.until(() => again.session.switcher.current === scene.id);
  assert.equal(again.session.hud.buttons.star.getAttribute('aria-pressed'), 'true');
  await secondDrawer.remove(pack.id);
  await again.until(() => again.session.switcher.current === 'plasma');
  assert.equal(again.saved().visualizerScene, 'plasma');
  assert.ok(!again.session.sceneList.options.has(scene.id));
  assert.ok(!again.session.shuffle.poolOf().includes(scene.id));
});

test('closing Settings mid-download leaves the Scenes drawer watching the same job', async (t) => {
  const api = server();
  api.running = true;
  let next;
  const changes = [];
  const scenes = createShaderPacksDrawer({
    el, listen, onPacksChanged: (change) => changes.push(change),
    deps: {
      request: api.request, setTimeout(fn) { next = fn; return 1; }, clearTimeout() { next = null; },
    },
  });
  t.after(() => scenes.destroy());
  const settings = createShaderPacksDrawer({ el, listen, settings: true, deps: api });
  await settings.install(pack.id);
  settings.destroy();
  assert.equal(scenes.job.state, 'running');
  api.running = false;
  await api.request('/api/v1/shaders-packs/install', { body: { id: pack.id } });
  next();
  await settle(() => changes.length);
  assert.equal(scenes.polling, false);
  assert.deepEqual(changes.map((change) => change.packId), [pack.id]);
});

test('an in-flight removal still updates Scenes after Settings is destroyed', async (t) => {
  const api = server();
  await api.request('/api/v1/shaders-packs/install', { body: { id: pack.id } });
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  const changes = [];
  const scenes = createShaderPacksDrawer({ el, listen, deps: api, onPacksChanged: (change) => changes.push(change) });
  t.after(() => scenes.destroy());
  const settings = createShaderPacksDrawer({ el, listen, settings: true, deps: {
    async request(path, options) {
      if (path.endsWith('/remove')) await wait;
      return api.request(path, options);
    },
  } });
  const removing = settings.remove(pack.id);
  await Promise.resolve();
  settings.destroy();
  release();
  await removing;
  assert.deepEqual(changes, [{ action: 'removed', packId: pack.id }]);
});

test('personal shader rescans replace the active program and fall back on deletion', async (t) => {
  const api = server();
  const tab = mount(api, { visualizerScene: personal.id });
  const { session } = tab;
  t.after(() => session.destroy());
  await tab.until(() => session.switcher.current === personal.id);
  const first = session.renderer.program;
  await session.shaders.refresh({ action: 'rescan' });
  await tab.until(() => first !== session.renderer.program);
  assert.equal(session.switcher.current, personal.id);
  assert.ok(api.calls.filter((url) => url === personal.url).length >= 2);
  const request = api.request;
  const absent = mount({
    request: (path, opts) => path.endsWith('/shaders/manifest') ? { shaders: [] } : request(path, opts),
  }, { visualizerScene: personal.id });
  t.after(() => absent.session.destroy());
  await absent.until(() => absent.session.switcher.current === 'plasma');
  assert.equal(absent.saved().visualizerScene, 'plasma');
});
