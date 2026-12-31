import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { initEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import { normalizeMpvBounds, refreshMpvStatus } from '../src/lib/mpv-client.js';
import { getState, setMode } from '../src/lib/state.js';
import { FIRST_FRAME_SAFETY_MS } from '../src/lib/video-veil.js';
import * as player from '../src/lib/player.js';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';

const settle = () => new Promise(setImmediate);
const movie = (key, metadata) => makeComputerItem({
  id: key.repeat(24), kind: 'video', title: key, duration: 120, ext: 'mkv', ...metadata,
});

test('catalog picture metadata accepts positive integer dimensions and quarter turns', () => {
  const metadata = entry => movie('a', entry)._extra.computer;
  const valid = metadata({ width: 1920, height: 1080, rotation: -90, display_aspect: 9 / 16 });
  assert.deepEqual([valid.width, valid.height, valid.rotation, valid.display_aspect], [1920, 1080, 270, 9 / 16]);
  for (const value of [0, -1, 1.5, Infinity, NaN, '1920', true, Number.MAX_VALUE]) {
    const bad = metadata({ width: value, height: 1080, rotation: value });
    assert.equal(bad.width, undefined);
    assert.equal(bad.height, undefined);
    if (value !== 0) assert.equal(bad.rotation, undefined);
  }
  for (const value of [0, -1, Infinity, NaN, '1.5', true]) {
    assert.equal(metadata({ display_aspect: value }).display_aspect, undefined);
  }
});

test('MPV corner radius accepts finite numbers within the picture and host limits', () => {
  const radius = corner_radius => normalizeMpvBounds({ width: 150, height: 49, visible: true, corner_radius }).corner_radius;
  for (const value of [undefined, null, false, true, -10, NaN, Infinity, '10']) assert.equal(radius(value), 0);
  assert.equal(radius(10.5), 10.5);
  assert.equal(radius(100), 24.5);
  assert.equal(normalizeMpvBounds({ width: 2000, height: 2000, corner_radius: 900 }).corner_radius, 500);
});

test('embedded MPV dock and native surface', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { document, elements } = createPlayerDom();
  const events = new EventTarget();
  for (const name of ['dispatchEvent', 'addEventListener', 'removeEventListener']) {
    document[name] = events[name].bind(events);
  }
  const window = Object.assign(new EventTarget(), {
    innerWidth: 1200, innerHeight: 800, getComputedStyle: () => ({ visibility: 'visible' }),
    setTimeout, clearTimeout,
  });
  const { app, 'video-el': video } = elements;
  const dock = document.register(new FakeElement('video-dock'));
  const veil = new FakeElement();
  dock.querySelector = selector => selector === '.video-veil' ? veil : null;
  const ratios = [];
  const ratio = () => Number(app.style['--picture-ratio']);
  Object.assign(app.style, {
    getPropertyValue: key => app.style[key],
    removeProperty: key => { delete app.style[key]; },
    setProperty(key, value) {
      app.style[key] = value;
      if (key === '--picture-ratio') ratios.push(ratio());
    },
  });
  dock.getBoundingClientRect = video.getBoundingClientRect = () => {
    const height = 320 / (ratio() || (16 / 9));
    return { left: window.innerWidth - 336, top: Math.min(400, window.innerHeight - height - 10), width: 320, height };
  };
  const mutations = [];
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(target) { if (target === document.body) mutations.push(this.callback); }
    disconnect() {}
  }
  const frames = [];
  window.requestAnimationFrame = callback => frames.push(callback);
  const paint = async () => {
    for (let n = 0; n < 2; n++) frames.splice(0).forEach(callback => callback());
    await settle();
  };
  const bounds = [];
  const shown = () => bounds.filter(body => body.visible).map(body => [Math.round(body.width), Math.round(body.height)]);
  let status = { video_ready: false, playing: true, width: 720, height: 576 };
  const load = Promise.withResolvers();
  let ack = Promise.withResolvers();
  let nativeVisible = true;
  let loadFails = false;
  let stopGate = null;
  let statusGate = null;
  const fetch = async (path, options = {}) => {
    const ok = data => Response.json({ ok: true, data });
    if (path === '/api/v1/session') return ok({ token: 'test' });
    if (path === '/api/v1/mpv/status') return ok({ state: 'ready', embedded_supported: true });
    if (path === '/api/v1/mpv/player/status' && statusGate) return ok(await statusGate.promise);
    if (path === '/api/v1/mpv/player/load') {
      await load.promise;
      if (loadFails) return Response.json({ ok: false }, { status: 409 });
    }
    if (path === '/api/v1/computer/play') {
      const { id } = JSON.parse(options.body);
      return ok({ url: `/api/v1/computer/media/${id}`, kind: id.startsWith('e') ? 'audio' : 'video', duration: 120 });
    }
    if (path === '/api/v1/media/register') return ok({ relay_url: '/api/v1/media/test-relay', media_id: 'test-relay' });
    if (path === '/api/v1/mpv/player/control') {
      const body = JSON.parse(options.body);
      if (body.action === 'bounds') {
        bounds.push(body);
        if (body.visible) await ack.promise;
      }
      if (body.action === 'stop' && stopGate) await stopGate.promise;
      return ok({ visible: body.visible && nativeVisible });
    }
    return ok({ active: true, running: true, position: 0, duration: 120, ...status });
  };
  const globals = { window, document, MutationObserver: Observer, fetch };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  getState().settings.useMpvForLocalVideo = true;
  player.initPlayer();
  player.stop();
  setMode('computer');
  await refreshMpvStatus();
  const poll = async () => { t.mock.timers.tick(250); await settle(); };
  const loading = () => {
    assert.equal(veil.dataset.veil, 'switching');
    assert.equal(veil.dataset.veilLogo, 'true');
    assert.ok(app.classList.contains('video-switching'));
    assert.ok(app.classList.contains('is-mpv'));
    assert.equal(video.hidden, false);
  };

  await t.test('catalog shape and logo survive file-loaded, provisional geometry and delayed bounds', async () => {
    const film = movie('a', { width: 800, height: 600 });
    const opening = player.playItem(film);
    assert.equal(getState().startingVideoId, film.id);
    await settle();
    loading();
    assert.equal(ratio(), 4 / 3);
    assert.equal(player.readMpvStageBounds().visible, false);
    load.resolve();
    await opening;
    await settle();
    loading();
    window.dispatchEvent(new Event('resize'));
    await poll();
    assert.deepEqual(ratios, [4 / 3], 'coded dimensions never replace the catalog shape');
    status = { ...status, display_aspect: 4 / 3, video_ready: true };
    await poll();
    frames.shift()();
    assert.deepEqual(shown(), []);
    frames.shift()();
    await settle();
    loading();
    assert.deepEqual(shown(), [[320, 240]]);
    ack.resolve();
    await settle();
    assert.equal(veil.dataset.veil, undefined);
    assert.equal(app.classList.contains('video-switching'), false);
    assert.deepEqual(ratios, [4 / 3]);
    assert.equal(getState().isPlaying, true);
    assert.equal(elements['player-bar'].inert, false);
    const stale = { active: true, running: true, position: 5, ...status };
    statusGate = Promise.withResolvers();
    await poll();
    await player.togglePlay();
    assert.equal(getState().isPlaying, false);
    statusGate.resolve(stale);
    statusGate = null;
    await settle();
    assert.equal(getState().isPlaying, false, 'a status request made before Pause cannot resume playback');
    status = { ...status, playing: false, paused: true };
    await poll();
    assert.equal(getState().isPlaying, false);
    assert.equal(getState().startingVideoId, null);
    assert.equal(elements['player-bar'].inert, false);
    status = { video_ready: false, width: 720, height: 576 };
    await poll();
    assert.deepEqual(ratios, [4 / 3], 'temporary loss of output does not resize the dock');
    const css = readCssSync('src/styles/base.css');
    assert.doesNotMatch(css, /is-mpv \.video-veil\s*\{[^}]*display:\s*none/);
  });

  await t.test('left, center and right preserve native dimensions, rounding and control cutouts', () => {
    const style = window.getComputedStyle;
    window.getComputedStyle = node => node === dock ? { borderWidth: '2px', borderRadius: '12px' } : style(node);
    const rect = dock.getBoundingClientRect;
    const previous = dock.dataset.dockPosition;
    const lookup = dock.querySelector;
    for (const width of [180, 320, 480]) {
      for (const position of ['bottom-left', 'bottom-center', 'bottom-right']) {
        dock.dataset.dockPosition = position;
        const left = position === 'bottom-left' ? 16 : position === 'bottom-right' ? 1184 - width : (1200 - width) / 2;
        const height = (width - 4) * 9 / 16;
        dock.getBoundingClientRect = () => ({ left, top: 300, width, height: height + 4 });
        video.getBoundingClientRect = () => ({ left: left + 2, top: 302, width: width - 4, height });
        dock.querySelectorAll = () => [0, 1, 2, 3].map(i => ({ getBoundingClientRect() {
          const right = left + width - 2 - 32 * i;
          return { top: 302, left: right - 32, right, width: 32, height: 32 };
        } }));
        assert.deepEqual(player.readMpvStageBounds(), {
          ...video.getBoundingClientRect(), visible: true, corner_radius: 10, controls_w: 128, controls_h: 32,
          dpr: 1, viewport_w: 1200, viewport_h: 800,
        });
        const right = left + width - 2 - 128;
        dock.querySelector = selector => selector === '.video-volume-hud:not([hidden])'
          ? { getBoundingClientRect: () => ({ left: right - 76, right, top: 302, width: 76, height: 32 }) }
          : lookup(selector);
        const measured = player.readMpvStageBounds();
        assert.equal(measured.visible, true);
        assert.equal(measured.controls_w, width === 180 ? 128 : 204);
        assert.equal(measured.controls_h, 32);
        dock.querySelector = lookup;
      }
    }
    dock.dataset.dockPosition = previous;
    delete dock.querySelectorAll;
    dock.getBoundingClientRect = video.getBoundingClientRect = rect;
    window.getComputedStyle = style;
  });

  await t.test('inset fractional borders once, preserving the controls and fullscreen edges', async () => {
    const original = window.getComputedStyle;
    const style = { borderWidth: '1.5px', borderTopLeftRadius: '12px' };
    window.getComputedStyle = node => node === dock ? style : original(node);
    const rect = video.getBoundingClientRect;
    const outer = rect();
    const inner = { left: outer.left + 1.5, top: outer.top + 1.5, width: outer.width - 3, height: outer.height - 3 };
    const right = inner.left + inner.width;
    dock.querySelectorAll = () => [{ getBoundingClientRect: () =>
      ({ top: inner.top, left: right - 32, right, width: 32, height: 32 }) }];
    const expected = { ...inner, visible: true, corner_radius: 10.5, controls_w: 32, controls_h: 32,
      dpr: 1, viewport_w: 1200, viewport_h: 800 };
    assert.deepEqual(player.readMpvStageBounds(), expected);
    video.getBoundingClientRect = () => inner;
    assert.deepEqual(player.readMpvStageBounds(), expected);
    window.dispatchEvent(new Event('resize'));
    await settle();
    assert.deepEqual(bounds.at(-1), { action: 'bounds', ...expected });
    video.getBoundingClientRect = rect;
    document.fullscreenElement = dock;
    document.dispatchEvent(new Event('fullscreenchange'));
    await settle();
    const full = { left: 0, top: 0, width: 1200, height: 800, visible: true, corner_radius: 0,
      dpr: 1, viewport_w: 1200, viewport_h: 800, controls_w: 32, controls_h: 32 };
    assert.deepEqual(player.readMpvStageBounds(), full);
    assert.deepEqual(bounds.at(-1), { action: 'bounds', ...full });
    const lookup = dock.querySelector;
    dock.querySelector = selector => selector === '.video-volume-hud:not([hidden])'
      ? { getBoundingClientRect: () => ({ width: 124, height: 32 }) } : lookup(selector);
    assert.deepEqual(player.readMpvStageBounds(), { ...full, controls_w: 156 });
    dock.querySelector = lookup;
    const query = document.querySelector;
    document.querySelector = selector => selector === 'dialog.guided-tour-modal[open]' ? {} : query?.call(document, selector);
    window.dispatchEvent(new Event('resize'));
    await settle();
    assert.equal(player.readMpvStageBounds().visible, false);
    assert.equal(bounds.at(-1).visible, false);
    document.querySelector = query;
    window.dispatchEvent(new Event('resize'));
    await settle();
    assert.deepEqual(bounds.at(-1), { action: 'bounds', ...full });
    document.fullscreenElement = null;
    document.dispatchEvent(new Event('fullscreenchange'));
    await settle();
    assert.deepEqual(bounds.at(-1), { action: 'bounds', ...expected });
    delete dock.querySelectorAll;
    document.fullscreenElement = null;
    window.getComputedStyle = original;
    window.dispatchEvent(new Event('resize'));
    await settle();
  });

  await t.test('floating blockers need a visible box intersecting on both axes', () => {
    const floating = rect => ({ getBoundingClientRect: () => rect });
    const nodes = [
      floating({ left: 900, top: 50, width: 260, height: 100 }),
      floating({ left: 900, top: 450, width: 0, height: 0 }),
      { ...floating({ left: 900, top: 450, width: 30, height: 30 }), getClientRects: () => [] },
    ];
    document.querySelectorAll = selector => selector.includes('favorite-undo-toast') ? nodes : [];
    assert.equal(player.readMpvStageBounds().visible, true);
    nodes.push(floating({ left: 900, top: 450, width: 30, height: 30 }));
    assert.equal(player.readMpvStageBounds().visible, false);
    nodes.length = 0;
    assert.equal(player.readMpvStageBounds().visible, true);
    for (const selector of ['.category-menu', '#np-options', '.np-wiki-editor', ':popover-open', '.computer-folders[data-floating="true"]']) {
      const matches = query => selector === ':popover-open'
        ? query.startsWith(':is(:popover-open)') : query.includes('favorite-undo-toast') && query.includes(selector);
      document.querySelectorAll = query => matches(query) ? [floating({ left: 10, top: 10, width: 50, height: 25 })] : [];
      assert.equal(player.readMpvStageBounds().visible, true, selector);
      document.querySelectorAll = query => matches(query) ? [floating({ left: 900, top: 450, width: 60, height: 30 })] : [];
      assert.equal(player.readMpvStageBounds().visible, false, selector);
    }
    for (const selector of ['.modal-backdrop', 'dialog[open]']) {
      document.querySelectorAll = query => query.includes(selector) ? [floating({ left: 10, top: 10, width: 20, height: 20 })] : [];
      assert.equal(player.readMpvStageBounds().visible, false, selector);
    }
    document.querySelectorAll = selector => selector.includes('select:open')
      ? [floating({ left: 10, top: 10, width: 50, height: 25 })] : [];
    assert.equal(player.readMpvStageBounds().visible, false, 'native select popup can extend beyond the control');
    document.querySelectorAll = () => [];
  });

  await t.test('EQ yields keyboard shortcuts even with its dialog clear of the native picture', () => {
    const backdrop = { matches: selector => selector === '.eq-backdrop' };
    const dialog = {
      matches: selector => selector === '.eq-modal', style: {},
      getBoundingClientRect: () => ({ left: 100, top: 50, width: 650, height: 650 }),
    };
    document.querySelectorAll = query => query.includes('.modal-backdrop') ? [backdrop, dialog] : [];
    assert.equal(player.readMpvStageBounds().visible, true);
    const space = Object.assign(new Event('keydown', { cancelable: true }), { key: ' ' });
    document.dispatchEvent(space);
    assert.equal(space.defaultPrevented, false);
    document.querySelectorAll = () => [];
  });

  await t.test('EQ chevron only hides intersecting video and recovers on resize or close', async () => {
    const trigger = new FakeElement('player-eq-quick', 'button');
    trigger.getBoundingClientRect = elements['player-eq'].getBoundingClientRect = () =>
      ({ left: 200, right: 240, top: 700, bottom: 736 });
    const eq = initEqQuickMenu({ button: trigger });
    const menu = () => document.body.children.find(el => el.dataset.eqQuickMenu && !el.removed);
    document.querySelectorAll = selector => selector.includes('.eq-quick-menu') && menu() ? [menu()] : [];
    const click = async () => {
      trigger.dispatchEvent(new Event('click'));
      if (menu()) menu().getBoundingClientRect = () => ({
        left: parseFloat(menu().style.left), top: parseFloat(menu().style.top), width: 248, height: 320,
      });
      mutations.forEach(callback => callback());
      await settle();
    };
    const resize = async (width, height = 800) => {
      window.innerWidth = width;
      window.innerHeight = height;
      window.dispatchEvent(new Event('resize'));
      await settle();
      assert.ok(menu(), 'the popover stays anchored during MPV resize');
    };
    const count = bounds.length;
    await click();
    assert.equal(bounds.length, count, 'the wide layout makes no extra native write');
    await resize(760);
    assert.equal(parseFloat(menu().style.left), 168);
    assert.equal(player.readMpvStageBounds().visible, true);
    await resize(560);
    assert.equal(parseFloat(menu().style.top), 72);
    assert.equal(player.readMpvStageBounds().visible, true);
    await resize(560, 500);
    assert.equal(bounds.at(-1).visible, false);
    assert.equal(dock.hasAttribute('data-mpv-blocked'), true);
    await resize(1200);
    assert.equal(bounds.at(-1).visible, true);
    await resize(784);
    assert.equal(parseFloat(menu().style.left), 192, 'touching edges get a gap');
    assert.equal(player.readMpvStageBounds().visible, true);
    await resize(560, 500);
    await click();
    assert.equal(bounds.at(-1).visible, true);
    eq.destroy();
    window.innerWidth = 1200;
    window.innerHeight = 800;
    window.dispatchEvent(new Event('resize'));
    await settle();
  });

  await t.test('replacement waits for corrected output, and a stale reveal cannot lift the next veil', async () => {
    bounds.length = ratios.length = 0;
    status = { video_ready: false, width: 1920, height: 1080 };
    await player.playItem(movie('b', {}));
    loading();
    await poll();
    assert.deepEqual(ratios, []);
    status = { ...status, display_aspect: 2.39, video_ready: true, paused: true };
    await poll();
    frames.shift()();
    frames.shift()();
    await settle();
    assert.deepEqual(ratios, [2.39]);
    assert.deepEqual(shown(), [[320, 134]]);
    assert.equal(veil.dataset.veil, undefined);
    status = { ...status, display_aspect: 9 / 16 };
    await player.playItem(movie('c', { width: 1920, height: 1080, rotation: 90 }));
    assert.equal(ratio(), 9 / 16);
    frames.shift()();
    status = { video_ready: false };
    await player.playItem(movie('d', { width: 800, height: 600 }));
    frames.shift()();
    await settle();
    loading();
    assert.deepEqual(shown(), [[320, 134]]);
    nativeVisible = false;
    t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
    await paint();
    assert.deepEqual(shown().at(-1), [320, 240], 'safety requests catalog bounds despite video_ready=false');
    loading();
    nativeVisible = true;
    await poll();
    assert.equal(veil.dataset.veil, undefined, 'the next poll retries without needing a focus event');
  });

  await t.test('an advancing HEVC clock reveals source, catalog or default geometry before safety', async () => {
    setMode('tuner');
    for (const [id, source, catalog] of [
      ['a', { width: 1920, height: 1080 }, {}], ['b', {}, { display_aspect: 16 / 9 }], ['a', {}, {}],
    ]) {
      status = { video_ready: false, playing: true, position: 0, ...source };
      await player.playItem(movie(id, catalog));
      await paint();
      loading();
      status.position = 0.5;
      status.buffering = true;
      await poll();
      await paint();
      loading();
      status.buffering = false;
      await poll();
      await paint();
      assert.equal(veil.dataset.veil, undefined);
      assert.deepEqual(shown().at(-1), [320, 180]);
    }
    setMode('computer');
  });

  await t.test('an in-flight acknowledgement from the previous panel cannot lift a new veil', async () => {
    status = { display_aspect: 16 / 9, video_ready: true, playing: true };
    ack = Promise.withResolvers();
    await player.playItem(movie('a', {}));
    await paint();
    loading();
    status = { video_ready: false };
    const next = player.playItem(movie('b', {}));
    await settle();
    ack.resolve();
    await next;
    await settle();
    loading();
  });

  await t.test('minimize while preparing fullscreen defers reveal, then windowed bounds recover', async () => {
    status = { display_aspect: 16 / 9, video_ready: true, paused: true };
    await player.playItem(movie('c', {}));
    loading();
    document.fullscreenElement = dock;
    const windowed = dock.getBoundingClientRect;
    dock.getBoundingClientRect = video.getBoundingClientRect = () => document.fullscreenElement === dock
      ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } : windowed();
    document.hidden = true;
    await paint();
    status = { ...status, display_aspect: 9 / 16 };
    await poll();
    await paint();
    assert.equal(ratio(), 9 / 16);
    assert.equal(bounds.at(-1).visible, false);
    loading();
    document.hidden = false;
    window.dispatchEvent(new Event('focus'));
    await settle();
    assert.deepEqual(shown().at(-1), [1200, 800]);
    assert.equal(veil.dataset.veil, undefined);
    document.fullscreenElement = null;
    window.dispatchEvent(new Event('resize'));
    await settle();
    assert.deepEqual(shown().at(-1), [320, 569]);
    dock.getBoundingClientRect = video.getBoundingClientRect = windowed;
  });

  await t.test('EOF, audio, stop and HTML handoffs discard the opening timer', async () => {
    const expectNoReveal = async count => {
      t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
      await paint();
      assert.equal(shown().length, count);
      assert.equal(app.classList.contains('is-mpv'), false);
    };
    status = { video_ready: false };
    await player.playItem(movie('a', {}));
    loading();
    const count = shown().length;
    player.stop();
    assert.equal(veil.dataset.veil, undefined);
    await expectNoReveal(count);

    await player.playItem(movie('a', {}));
    status = { video_ready: false, eof: true };
    await poll();
    assert.equal(veil.dataset.veil, undefined);
    await expectNoReveal(count);

    status = { video_ready: false };
    await player.playItem(movie('a', {}));
    await player.playItem(makeComputerItem({ id: 'e'.repeat(24), kind: 'audio', title: 'Audio' }));
    assert.equal(veil.dataset.veil, undefined);
    await expectNoReveal(count);

    await player.playItem(movie('a', {}));
    await player.playItem(movie('b', {}), { skipMpv: true });
    await expectNoReveal(count);
    await player.playItem(movie('a', {}));
    loading();

    loadFails = true;
    stopGate = Promise.withResolvers();
    const fallback = player.playItem(movie('d', { width: 800, height: 600 }));
    await settle();
    assert.equal(app.classList.contains('is-mpv'), false);
    assert.equal(ratio(), 4 / 3);
    assert.equal(veil.dataset.veil, 'switching', 'HTML fallback keeps the existing loading veil');
    stopGate.resolve();
    await fallback;
    await expectNoReveal(count);
    player.stop();
    assert.equal(veil.dataset.veil, undefined);
  });
});
