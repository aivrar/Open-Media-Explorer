import { readSettingsSource } from './helpers/read-module-group.js';
import { readCss } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';
import { lockComputerMediaNow, markComputerMediaUnlocked } from '../src/lib/computer-lock.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { refreshMpvStatus, resetMpvClientForTests } from '../src/lib/mpv-client.js';
import { getState, normalizeSettings, saveSettings, setMode } from '../src/lib/state.js';
import {
  browserAction, cancelPendingBrowserSeek, fetchBrowserState, getBrowserState, getBrowserTimeline,
  seekBrowserMedia, setBrowserVideoFlip, subscribeBrowserState,
} from '../src/lib/browser-client.js';
import {
  beginMpvPlayback, getMpvSnapshot, resetMpvPlaybackForTests, seekMpvByDelta,
  getMpvScrubPosition, noteMpvScrub, seekMpvByKey, seekMpvPlayback,
} from '../src/lib/mpv-playback.js';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const ok = data => Response.json({ ok: true, data });
const settle = () => new Promise(setImmediate);

test('Playback controls default to visible and only explicit false hides them', async () => {
  const settings = await readSettingsSource();
  for (const [field, id] of [['showSkipButtons', 'skip-buttons'], ['showVideoFlipButton', 'video-flip-button']]) {
    assert.equal(getState().settings[field], true);
    assert.equal(normalizeSettings({})[field], true);
    assert.equal(normalizeSettings({ [field]: null })[field], true);
    assert.equal(normalizeSettings({ [field]: false })[field], false);
    assert.ok(settings.includes('id="settings-' + id + '" type="checkbox" class="switch" data-field="' + field + '"'));
  }
});

test('skip buttons stay together after Stop and flip follows the meter in seekable and live grids', async () => {
  const html = await read('src/index.html');
  const css = await readCss('src/styles/base.css');
  const controls = html.split('<div class="player-controls">')[1].split('</div>')[0];
  assert.deepEqual([...controls.matchAll(/<button id="player-([^"]+)"/g)].map(m => m[1]),
    ['play', 'stop', 'skip-back', 'skip-forward', 'next-broken', 'previous-part', 'next-part', 'shuffle']);
  assert.match(controls, /id="player-skip-back"[^>]*aria-label="Back 10 seconds"[^>]* hidden>\s*<svg width="20" height="20"[^]*?>10<\/text>\s*<\/svg>\s*<\/button>\s*<button id="player-skip-forward"[^>]*aria-label="Forward 10 seconds"[^>]* hidden>\s*<svg width="20" height="20"[^]*?>10<\/text>\s*<\/svg>\s*<\/button>\s*<button id="player-next-broken"/);
  assert.match(html, /id="player-meter"[^]*?<\/div>\s*<button id="player-flip"[^>]*aria-pressed="false"[^>]* hidden>\s*<svg width="18" height="18"[^]*?<\/button>\s*<span id="player-time"/);
  assert.match(css, /#video-el\.is-flipped-x\s*\{\s*transform: scaleX\(-1\);\s*transform-origin: center;/);
  assert.match(html, /id="video-flip-btn" class="video-flip-btn" type="button" hidden aria-pressed="false"/);
  assert.match(css, /#video-dock:fullscreen \.video-flip-btn \{ right: 44px; opacity: 1; \}/);
  assert.match(css, /\.player-skip-btn\s*\{\s*width: 34px; height: 38px; flex: none;/);
  assert.match(css, /\.player-flip-btn\[aria-pressed="true"\]\s*\{\s*color: var\(--accent\)/);
  assert.match(css, /\.player-progress:has\(> #player-flip:not\(\[hidden\]\)\)\s*\{\s*grid-template-columns: auto auto auto minmax\(96px, 1fr\) auto;/);
  assert.match(css, /\.player-progress:has\(#player-seek\.is-live\):has\(> #player-flip:not\(\[hidden\]\)\)\s*\{\s*grid-template-columns: auto auto auto;/);
});

test('compact, live, and wide grids remove hidden slots even with the flip button visible', async () => {
  const css = await readCss('src/styles/base.css');
  const wide = await read('src/styles/wide-waveform.css');
  const fits = '[data-fit="time"], [data-fit="record"], [data-fit="eq"], [data-fit="stack"]';
  const compact = '.player-bar:is(' + fits + ') .player-progress';
  const live = ':has(#player-seek.is-live)';
  const flip = ':has(> #player-flip:not([hidden]))';
  // Both selectors include the two IDs. The compact one also adds a class and an attribute.
  const badge = '.player-progress' + live + ' > #player-time';
  assert.ok(css.includes(badge + ' {\n  display: inline-flex;') || css.includes(badge + ' {\r\n  display: inline-flex;'));
  assert.match(css.split(compact + live + ' > #player-time')[1], /^\s*\{\s*display: none;/);
  const hidden = css.split('.player-progress:has(> #player-meter[hidden]),')[1].split(compact + flip)[0];
  assert.ok(hidden.includes('[data-fit="meter"], ' + fits));
  assert.ok(hidden.includes(flip));
  assert.match(hidden, /grid-template-columns: auto auto minmax\(96px, 1fr\) auto;/);
  for (const [index, name] of ['#player-flip', '#player-time', ':is(#player-waveform, #player-seek)', '#player-dur'].entries()) {
    assert.ok(hidden.includes('& > ' + name + ' { grid-column: ' + (index + 1) + '; }'));
  }
  assert.ok(hidden.includes('&' + live + ' { grid-template-columns: auto auto; }'));
  assert.ok(css.split(compact + flip)[1].includes('&' + live + ' { grid-template-columns: auto; }'));
  const wideBar = '#app[data-wide-waveform="true"] #player-bar';
  const wideFlip = wideBar + ' .player-progress' + flip;
  assert.match(wide.split(wideFlip)[1], /^\s*\{\s*grid-template-columns: auto auto;\s*& > #player-flip \{ grid-column: 2;/);
  assert.ok(wide.includes(wideFlip + ':has(> #player-meter[hidden])'));
  const compactWide = wideBar + ':is([data-fit="meter"], ' + fits + ') .player-progress' + flip;
  assert.match(wide.split(compactWide)[1], /^[^{]*\{\s*grid-template-columns: auto;\s*& > #player-flip \{ grid-column: 1;/);
});

test('hidden flip and meter leave no empty column or stacked live progress slot', async () => {
  const css = (await readCss('src/styles/base.css')).replace(/\s+/g, ' ');
  const fits = '[data-fit="time"], [data-fit="record"], [data-fit="eq"], [data-fit="stack"]';
  const hidden = ':has(> #player-flip[hidden])';
  const noMeter = ':where( .player-progress:has(> #player-meter[hidden]), .player-bar:is([data-fit="meter"], '
    + fits + ') .player-progress )' + hidden;
  const progress = css.split(noMeter)[1];
  assert.ok(progress.startsWith(' { grid-template-columns: auto minmax(96px, 1fr) auto;'
    + ' & > #player-time { grid-column: 1; } & > :is(#player-waveform, #player-seek) { grid-column: 2; }'
    + ' & > #player-dur { grid-column: 3; } &:has(#player-seek.is-live) { grid-template-columns: auto; }'));
  assert.ok(css.includes(':where(.player-bar:is(' + fits + ')) .player-progress' + hidden
    + ' { grid-template-columns: minmax(96px, 1fr); & > :is(#player-waveform, #player-seek) { grid-column: 1; }'));
  assert.ok(css.includes('#player-bar[data-fit="stack"]:has(#player-seek.is-live):has(#player-flip[hidden]) {'
    + ' grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "primary primary" "actions volume";'
    + ' & .player-progress { display: none; }'));
});

test('wide waveform removes empty progress tracks in full, compact, measuring and stacked grids', async () => {
  const css = (await read('src/styles/wide-waveform.css')).replace(/\s+/g, ' ');
  const bar = '#app[data-wide-waveform="true"] #player-bar';
  const hidden = ':has(#player-flip[hidden])';
  const empty = ':is(:has(#player-meter[hidden]), [data-fit="meter"]';
  const compact = '[data-fit="time"], [data-fit="record"], [data-fit="eq"]';
  const collapse = ' grid-template-areas: "meta controls actions volume"; & .player-progress { display: none; }';
  assert.ok(css.includes(bar + ':not(.is-capture-only):not([data-measuring]):not([data-fit="stack"])'
    + hidden + empty + ', ' + compact + ') { grid-template-columns: minmax(var(--player-meta-min), 1fr) auto auto auto;' + collapse));
  assert.ok(css.includes(bar + '[data-measuring]:is(' + compact + ')' + hidden + ', '
    + bar + '[data-measuring]:not(.is-capture-only):not([data-fit="stack"])' + hidden + empty
    + ') { grid-template-columns: var(--player-meta-min) repeat(3, max-content);' + collapse));
  assert.ok(css.includes(bar + '[data-fit="stack"]' + hidden + ' { grid-template-columns: minmax(0, 1fr) auto;'
    + ' grid-template-areas: "primary primary" "actions volume"; & .player-progress { display: none; }'));
});

test('Browser flip responds immediately, sends changes in order and rolls back a failed change', async () => {
  const sent = [];
  const first = Promise.withResolvers();
  const request = async (path, { body }) => {
    assert.equal(path, '/api/v1/browser/action');
    sent.push(body);
    if (sent.length === 1) await first.promise;
    return { available: true, video_flipped: body.flipped };
  };
  const on = setBrowserVideoFlip(true, request);
  assert.equal(getBrowserState().video_flipped, true);
  const off = setBrowserVideoFlip(false, request);
  assert.equal(getBrowserState().video_flipped, false);
  first.resolve();
  await Promise.all([on, off]);
  assert.deepEqual(sent, [{ action: 'video_flip', flipped: true }, { action: 'video_flip', flipped: false }]);
  assert.equal(getBrowserState().video_flipped, false);
  await setBrowserVideoFlip(true, async () => ({ available: true, video_flipped: false }));
  assert.equal(getBrowserState().video_flipped, false, 'native rollback can arrive in the action response');
  const offline = async () => { throw new Error('offline'); };
  await assert.rejects(setBrowserVideoFlip(true, offline), /offline/);
  assert.equal(getBrowserState().video_flipped, false);
  await Promise.all([true, false].map(flag => assert.rejects(setBrowserVideoFlip(flag, offline), /offline/)));
  assert.equal(getBrowserState().video_flipped, false);
});

test('a newer Browser poll wins over the final stale seek reply or a rejected seek', async t => {
  await fetchBrowserState(async () => ({ available: true, ready: true, rev: 9, media_position: 10,
    media_duration: 90, media_seekable: true, media_paused: true }));
  const samples = [];
  t.after(subscribeBrowserState(state => samples.push(state.media_position)));
  for (const rev of [11, 12]) {
    const pending = Promise.withResolvers();
    seekBrowserMedia(30, { immediate: true }, () => pending.promise);
    await fetchBrowserState(async () => ({ rev, media_position: 25 }));
    assert.equal(getBrowserTimeline().position, 30);
    if (rev === 11) pending.resolve({ state: { rev: 10, media_position: 30 } });
    else pending.reject(new Error('offline'));
    await settle();
    assert.equal(getBrowserTimeline().position, 25);
    assert.equal(getBrowserState().rev, rev);
    assert.equal(samples.at(-1), 25);
  }
  await fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
});

for (const partial of [{ media_duration: 120 }, { media_paused: true }]) {
  test(`a newer ${Object.keys(partial)[0]} poll preserves the Browser seek correction`, async t => {
    await fetchBrowserState(async () => ({ rev: 9, ready: true, media_position: 10,
      media_duration: 90, media_paused: false }));
    t.after(() => fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null })));
    const samples = [];
    t.after(subscribeBrowserState(state => samples.push(state.media_position)));
    const pending = Promise.withResolvers();
    seekBrowserMedia(30, { immediate: true }, () => pending.promise);
    await fetchBrowserState(async () => ({ rev: 12, ...partial }));
    assert.equal(getBrowserState().media_position, 30);
    pending.resolve({ state: { rev: 10, media_position: 25 } });
    await settle();
    const state = getBrowserState();
    assert.equal(state.media_position, 25);
    assert.equal(samples.at(-1), 25);
    assert.equal(state.rev, 12);
    assert.equal(state.media_duration, partial.media_duration ?? 90);
    assert.equal(state.media_paused, partial.media_paused ?? false);
  });
}

test('an unsent Browser seek while not ready does not suppress the next poll', async t => {
  await fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
  t.after(() => {
    cancelPendingBrowserSeek();
    return fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
  });
  const request = t.mock.fn();
  seekBrowserMedia(30, { immediate: true }, request);
  await fetchBrowserState(async () => ({ rev: 5, ready: true, media_position: 12 }));
  assert.equal(request.mock.callCount(), 0);
  assert.equal(getBrowserState().media_position, 12);
});

test('a duration poll does not give an older deferred position a newer revision', async t => {
  await fetchBrowserState(async () => ({ rev: 8, ready: true, media_position: 10, media_duration: 90 }));
  t.after(() => fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null })));
  const pending = Promise.withResolvers();
  seekBrowserMedia(30, { immediate: true }, () => pending.promise);
  await fetchBrowserState(async () => ({ rev: 9, media_position: 15 }));
  await fetchBrowserState(async () => ({ rev: 12, media_duration: 120 }));
  pending.resolve({ state: { rev: 10, media_position: 25, media_duration: 90 } });
  await settle();
  assert.equal(getBrowserState().media_position, 25);
  assert.equal(getBrowserState().media_duration, 120);
  assert.equal(getBrowserState().rev, 12);
});

test('a Browser poll clearing the timeline during seek debounce cancels the unsent target', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await fetchBrowserState(async () => ({ rev: 19, ready: true, media_position: 10,
    media_duration: 90, media_seekable: true }));
  t.after(() => {
    cancelPendingBrowserSeek();
    return fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
  });
  const request = t.mock.fn();
  seekBrowserMedia(80, {}, request);
  assert.equal(getBrowserState().media_position, 80);
  await fetchBrowserState(async () => ({ rev: 20, ready: false, media_position: null, media_seekable: false }));
  t.mock.timers.tick(100);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(getBrowserState().media_position, null);
});

async function startDebouncedBrowserSeek(t, poll, request) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    cancelPendingBrowserSeek();
    return fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
  });
  await fetchBrowserState(async () => ({ rev: 1, ready: true, media_position: 10, media_duration: 90 }));
  seekBrowserMedia(30, {}, request);
  await fetchBrowserState(async () => poll);
  assert.equal(getBrowserState().media_position, 30);
}

test('cancelling repeated debounced Browser seeks restores the intervening poll', async t => {
  const request = t.mock.fn();
  await startDebouncedBrowserSeek(t, { rev: 2, media_position: 12 }, request);
  seekBrowserMedia(40, {}, request);
  assert.equal(getBrowserState().media_position, 40);
  cancelPendingBrowserSeek();
  t.mock.timers.tick(100);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(getBrowserState().media_position, 12);
});

test('losing readiness after repeated debounced Browser seeks restores a cleared timeline', async t => {
  const request = t.mock.fn();
  await startDebouncedBrowserSeek(t, { rev: 4, media_position: null }, request);
  seekBrowserMedia(40, {}, request);
  assert.equal(getBrowserState().media_position, 40);
  await fetchBrowserState(async () => ({ rev: 5, ready: false }));
  t.mock.timers.tick(100);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(getBrowserState().media_position, null);
});

for (const response of [{ rev: 3, media_position: 40 }, { media_position: 40 }]) {
  test(`an immediate Browser seek reply ${response.rev ? 'with' : 'without'} a revision beats a pre-dispatch poll`, async t => {
    const request = t.mock.fn(async () => ({ state: response }));
    await startDebouncedBrowserSeek(t, { rev: 2, media_position: 12 }, request);
    seekBrowserMedia(40, { immediate: true }, request);
    await settle();
    assert.deepEqual(request.mock.calls.map(call => call.arguments[1].body.position), [40]);
    assert.equal(getBrowserState().media_position, 40);
  });
}

test('a queued Browser seek releases polls if readiness is lost before dispatch', async t => {
  await fetchBrowserState(async () => ({ rev: 1, ready: true, media_position: 10, media_duration: 90 }));
  t.after(() => {
    cancelPendingBrowserSeek();
    return fetchBrowserState(async () => ({ rev: 0, ready: false, media_position: null }));
  });
  const first = Promise.withResolvers();
  const queued = t.mock.fn();
  seekBrowserMedia(20, { immediate: true }, () => first.promise);
  seekBrowserMedia(30, { immediate: true }, queued);
  await fetchBrowserState(async () => ({ rev: 3, ready: false }));
  first.resolve({ state: { rev: 2, media_position: 20 } });
  await settle();
  await fetchBrowserState(async () => ({ rev: 5, ready: true, media_position: 12 }));
  assert.equal(queued.mock.callCount(), 0);
  assert.equal(getBrowserState().media_position, 12);
});

test('a cleared Browser timeline supersedes a deferred position and a stale seek reply', async () => {
  await fetchBrowserState(async () => ({ available: true, ready: true, rev: 10, media_position: 10,
    media_duration: 120, media_seekable: true }));
  const pending = Promise.withResolvers();
  seekBrowserMedia(30, { immediate: true }, () => pending.promise);
  await fetchBrowserState(async () => ({ rev: 12, media_position: 25, media_duration: 120, media_seekable: true }));
  await fetchBrowserState(async () => ({ rev: 13, media_position: null, media_duration: null,
    media_seekable: false, media_live: false }));
  pending.resolve({ state: { rev: 11, media_position: 30 } });
  await settle();
  const state = getBrowserState();
  assert.equal(state.rev, 13);
  assert.equal(state.media_position, null);
  assert.equal(state.media_duration, null);
  assert.equal(state.media_seekable, false);
  assert.equal(state.media_live, false);
  await fetchBrowserState(async () => ({ rev: 0, ready: false }));
});

test('injected Browser mirror waits for the document and styles replacement videos with one rule', async () => {
  const styles = [];
  const document = new EventTarget();
  document.querySelectorAll = () => [];
  document.querySelector = () => null;
  document.getElementById = id => styles.find(style => style.id === id);
  document.createElement = tag => ({ tag, remove() { styles.splice(styles.indexOf(this), 1); } });
  const page = {
    document, location: { hostname: 'example.org', href: 'https://example.org/' },
    navigator: {}, HTMLMediaElement: function () {}, addEventListener() {},
  };
  page.window = page;
  vm.runInNewContext(await read('worldmedia_browser_scripts/browser_eq_media.js'), page);
  const { setVideoFlip } = page.__wmBrowserMedia;
  assert.equal(setVideoFlip(true), true);
  assert.equal(styles.length, 0);
  document.head = { appendChild(style) { styles.push(style); } };
  document.dispatchEvent(new Event('DOMContentLoaded'));
  assert.equal(styles.length, 1);
  setVideoFlip(true);
  assert.equal(styles.length, 1);
  assert.equal(styles[0].tag, 'style');
  assert.equal(styles[0].id, 'wm-browser-video-flip');
  assert.equal(styles[0].textContent, 'video { scale: -1 1 !important; }');
  assert.equal(setVideoFlip(false), false);
  assert.equal(styles.length, 0);
});

test('Browser flip styles open shadow trees, same-origin frames, and replacement SPA content', async () => {
  const observed = new Set();
  let mutate;
  class MutationObserver {
    constructor(fn) { mutate = fn; }
    observe(node) { observed.add(node); }
    disconnect() { observed.clear(); }
  }
  function scope(ownerDocument = null) {
    const root = Object.assign(new EventTarget(), {
      ownerDocument, children: [], nodeType: ownerDocument ? 11 : 9, defaultView: {},
      getRootNode: () => root,
      getElementById: id => root.children.find(el => el.id === id),
      querySelectorAll: selector => selector === '*' ? root.children
        : root.children.filter(el => ['VIDEO', 'AUDIO'].includes(el.tagName)),
      createElement: tag => ({ tagName: tag.toUpperCase() }),
      appendChild(el) {
        root.children.push(el);
        el.remove = () => root.children.splice(root.children.indexOf(el), 1);
      },
    });
    if (!ownerDocument) root.head = root.documentElement = root;
    return root;
  }
  const document = scope();
  class Element {
    attachShadow({ mode }) {
      const root = scope(document);
      root.host = this;
      if (mode === 'open') this.shadowRoot = root;
      return root;
    }
  }
  const mounted = new Element();
  document.appendChild(mounted);
  const shadow = scope(document);
  const child = scope();
  const nested = scope(child);
  const host = shadowRoot => ({ shadowRoot, nodeType: 1, querySelectorAll: () => [] });
  class FrameElement {
    attachShadow({ mode }) {
      const root = scope(child);
      root.host = this;
      if (mode === 'open') this.shadowRoot = root;
      return root;
    }
  }
  const frameHost = new FrameElement();
  child.appendChild(frameHost);
  const contentWindow = { Element: FrameElement, document: child };
  const frame = Object.assign(new EventTarget(), { tagName: 'IFRAME', contentDocument: child, contentWindow });
  document.appendChild(host(shadow));
  shadow.appendChild(frame);
  child.appendChild(host(nested));
  document.appendChild(Object.assign(new EventTarget(), { tagName: 'IFRAME', contentDocument: null }));
  const audio = { tagName: 'AUDIO', currentSrc: 'song.mp3', paused: false, readyState: 4, duration: 30 };
  document.appendChild(audio);
  const listeners = new Map();
  const page = {
    document, Element, MutationObserver, location: { hostname: 'example.org', href: 'https://example.org/' },
    navigator: {}, HTMLMediaElement: function () {}, addEventListener(type, fn) { listeners.set(type, fn); },
  };
  page.window = page;
  vm.runInNewContext(await read('worldmedia_browser_scripts/browser_eq_media.js'), page);
  const media = page.__wmBrowserMedia;
  assert.equal(media.getPlaybackState().hasVideo, false);
  const video = { ...audio, tagName: 'VIDEO', currentSrc: 'movie.mp4', videoWidth: 0, videoHeight: 720 };
  nested.appendChild(video);
  assert.equal(media.getPlaybackState().hasVideo, false, 'audio-only video tag');
  video.videoWidth = 1280;
  video.paused = true;
  assert.equal(media.getPlaybackState().hasVideo, false, 'playing audio wins over unrelated paused video');
  video.paused = false;
  assert.equal(media.getPlaybackState().hasVideo, true);
  video.ended = true;
  assert.equal(media.getPlaybackState().hasVideo, false);
  const style = root => root.getElementById('wm-browser-video-flip');
  media.setVideoFlip(true);
  for (const root of [document, shadow, child, nested]) {
    assert.ok(observed.has(root));
    assert.equal(style(root).textContent, 'video { scale: -1 1 !important; }');
    style(root).remove();
    mutate([{ target: root, addedNodes: [] }]);
    assert.ok(style(root));
  }
  const dynamic = mounted.attachShadow({ mode: 'open' });
  assert.ok(style(dynamic), 'no mutation or media event is needed');
  assert.ok(observed.has(dynamic));
  const inner = { ...video, ended: false, currentTime: 12 };
  listeners.get('playing')({ type: 'playing', target: mounted, composedPath: () => [inner, dynamic, mounted] });
  assert.equal(media.getPlaybackState().position, 12, 'the composed path identifies the inner video');
  const frameRoot = frameHost.attachShadow({ mode: 'open' });
  assert.ok(style(frameRoot));
  assert.ok(observed.has(frameRoot));
  // Model capture within this shadow tree only. The window never sees playing.
  const frameVideo = Object.assign(new EventTarget(), inner, { currentTime: 47, duration: 120 });
  frameRoot.appendChild(frameVideo);
  frameVideo.addEventListener('playing', event => {
    assert.equal(event.composed, false);
    const captured = new Event(event.type);
    Object.defineProperty(captured, 'target', { value: event.target });
    captured.composedPath = () => [event.target, frameRoot];
    frameRoot.dispatchEvent(captured);
  });
  frameVideo.dispatchEvent(new Event('playing', { composed: false }));
  assert.equal(media.getPlaybackState().position, 47, 'playing overrides the previously active video');
  const closed = new Element().attachShadow({ mode: 'closed' });
  assert.equal(style(closed), undefined);
  const added = scope(document);
  const replacement = host(added);
  document.appendChild(replacement);
  mutate([{ target: document, addedNodes: [replacement] }]);
  assert.ok(style(added));
  frame.contentDocument = contentWindow.document = scope();
  contentWindow.Element = class {
    attachShadow() { return scope(contentWindow.document); }
  };
  frame.dispatchEvent(new Event('load'));
  assert.ok(style(frame.contentDocument));
  const afterLoad = new contentWindow.Element().attachShadow({ mode: 'open' });
  assert.ok(style(afterLoad));
  media.setVideoFlip(false);
  assert.equal(observed.size, 0);
  for (const root of [document, shadow, child, nested, added, dynamic, frameRoot, afterLoad, frame.contentDocument]) assert.equal(style(root), undefined);
  shadow.appendChild = () => { throw new Error('injection failed'); };
  assert.throws(() => media.setVideoFlip(true), /injection failed/);
  assert.equal(observed.size, 0);
  assert.equal(style(document), undefined);
});

test('a trusted gesture in a same-origin iframe adopts the video volume once', async () => {
  function events() {
    const listeners = new Map();
    return {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      fire(type, target) {
        const event = { type, target, isTrusted: true };
        for (const fn of listeners.get(type) || []) fn(event);
      },
    };
  }
  let now = 10000;
  const video = { tagName: 'VIDEO', currentSrc: 'movie.mp4', duration: 120, volume: 1, muted: false };
  const child = { ...events(), querySelectorAll: () => [video] };
  const win = { ...events(), document: child };
  const frame = { tagName: 'IFRAME', contentDocument: child, contentWindow: win };
  const page = {
    ...events(), document: { querySelectorAll: sel => sel === '*' ? [frame] : [] },
    navigator: {}, location: { hostname: 'example.org' }, HTMLMediaElement: function () {},
    Date: { now: () => now },
  };
  page.window = page;
  vm.runInNewContext(await read('worldmedia_browser_scripts/browser_eq_media.js'), page);
  const media = page.__wmBrowserMedia;
  assert.equal(media.setVolume(80).seq, 0);
  assert.equal(video.volume, 0.8);
  now += 2000;
  win.fire('pointerdown', video);
  video.volume = 0.35;
  child.fire('volumechange', video);
  assert.equal(video.volume, 0.35);
  assert.equal(media.getVolumeState().volume, 35);
  assert.equal(media.getVolumeState().seq, 1);
  now += 2000;
  video.volume = 1;
  child.fire('volumechange', video);
  assert.equal(video.volume, 0.35, 'later site changes respect the adopted app volume');
});

test('Browser timeline and seek prefer the same playing iframe video over a paused page video', async () => {
  const paused = { tagName: 'VIDEO', currentSrc: 'paused.mp4', videoWidth: 640, videoHeight: 480,
    paused: true, readyState: 4, duration: 600, currentTime: 5 };
  const playing = { ...paused, currentSrc: 'playing.mp4', paused: false, currentTime: 200 };
  const iframe = { tagName: 'IFRAME', contentDocument: { querySelectorAll: () => [playing] } };
  const document = { querySelectorAll: sel => sel === '*' ? [paused, iframe] : [paused] };
  const page = {
    document, navigator: {}, location: { hostname: 'example.org' },
    HTMLMediaElement: function () {}, addEventListener() {},
  };
  page.window = page;
  vm.runInNewContext(await read('worldmedia_browser_scripts/browser_eq_media.js'), page);
  const media = page.__wmBrowserMedia;
  assert.equal(media.getPlaybackState().position, 200);
  assert.equal(JSON.parse(media.seekTo(210)).position, 210);
  assert.equal(playing.currentTime, 210);
  assert.equal(paused.currentTime, 5);
  playing.seekable = { length: 1, start: () => 0, end: () => 25 };
  assert.deepEqual(JSON.parse(media.seekTo(30)), {
    position: 25, duration: 600, paused: false, live: false, seekable: true, hasVideo: true, rate: 1,
  });
  playing.seekable = { length: 0 };
  assert.equal(media.seekTo(10), null);
  assert.equal(playing.currentTime, 25);
});

test('Browser recognizes a live video backed only by srcObject', async () => {
  const stream = { tagName: 'VIDEO', srcObject: {}, currentSrc: '', src: '', readyState: 0,
    paused: false, currentTime: 0, duration: Infinity, videoWidth: 1280, videoHeight: 720 };
  const page = { document: { querySelectorAll: () => [stream] }, navigator: {}, location: { hostname: 'example.org' },
    HTMLMediaElement: function () {}, addEventListener() {} };
  page.window = page;
  vm.runInNewContext(await read('worldmedia_browser_scripts/browser_eq_media.js'), page);
  const state = page.__wmBrowserMedia.getPlaybackState();
  assert.equal(state.hasVideo, true);
  assert.equal(state.live, true);
  assert.equal(state.seekable, false);
});

test('unseekable MPV rejects keyboard, direct, delta and scrub seeks without moving the timeline', async t => {
  // A preceding player test can leave its DOM bridge installed in shared runs.
  resetMpvPlaybackForTests();
  t.after(resetMpvPlaybackForTests);
  const commands = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path.endsWith('/session')) return ok({ token: 'test' });
    if (path.endsWith('/control')) commands.push(JSON.parse(options.body));
    return ok({ position: 25, duration: 60, active: true, running: true, seekable: false });
  });
  await beginMpvPlayback({ payload: { item_id: 'c'.repeat(24) } });
  seekMpvByKey({ key: 'ArrowRight', repeat: false });
  await seekMpvPlayback(38, { immediate: true });
  assert.equal(seekMpvByDelta(10), false);
  noteMpvScrub(44, 'bar');
  await settle();
  assert.equal(getMpvSnapshot().position, 25);
  assert.equal(getMpvScrubPosition(), null);
  assert.ok(!commands.some(c => c.action === 'seek'));
});

test('MPV accumulates rapid skips from the pending target and clamps both ends', async t => {
  t.after(resetMpvPlaybackForTests);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path.endsWith('/session')) return ok({ token: 'test' });
    if (options.body) sent.push(JSON.parse(options.body));
    return ok({ position: 25, duration: 40, active: true, running: true });
  });
  assert.equal(seekMpvByDelta(10), false);
  await beginMpvPlayback({ payload: { item_id: 'a'.repeat(24), flip_h: true } });
  assert.equal(sent[0].flip_h, true);
  for (const bad of [0, Infinity, NaN, '10']) assert.equal(seekMpvByDelta(bad), false);
  for (const [delta, expected] of [[-10, 15], [-10, 5], [-10, 0], [10, 10], [10, 20], [30, 40]]) {
    assert.equal(seekMpvByDelta(delta), true);
    assert.equal(getMpvSnapshot().position, expected);
  }
  await settle();
  assert.deepEqual(sent.filter(body => body.action === 'seek').map(body => body.seconds), [15, 40]);
});

test('bar follows HTML5, Browser and MPV timelines and resets mirror on stop', async t => {
  const { elements, document } = createPlayerDom();
  const documentEvents = new EventTarget();
  document.addEventListener = documentEvents.addEventListener.bind(documentEvents);
  document.removeEventListener = documentEvents.removeEventListener.bind(documentEvents);
  const button = id => document.register(new FakeElement(id, 'button'));
  const back = button('player-skip-back');
  const forward = button('player-skip-forward');
  const flip = button('player-flip');
  const fullscreenFlip = button('video-flip-btn');
  const click = el => el.dispatchEvent(new Event('click'));
  const video = elements['video-el'];
  const dock = document.register(new FakeElement('video-dock'));
  const overlay = document.register(new FakeElement('video-flip-cues'));
  overlay.replaceChildren = (...lines) => { overlay.children = lines; };
  const track = Object.assign(new EventTarget(), { kind: 'captions', mode: 'disabled', activeCues: [] });
  video.textTracks = Object.assign(new EventTarget(), { length: 1, 0: track });
  const audio = elements['audio-el'];
  const actions = [];
  const loads = [];
  const controls = [];
  let loadGate = Promise.withResolvers();
  const statusReady = Promise.withResolvers();
  let rejectFlip = false;
  let flipGate;
  let seekable = true;
  let delayedSeeks;
  let adjustedPosition;
  const storage = new Map();
  const original = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  Object.assign(globalThis, { document, window: {}, localStorage: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  } });
  const browser = {
    available: true, ready: true, visible: true, url: 'https://example.org/video', title: 'Video',
    playing_audio: true, media_paused: true, media_position: 8, media_duration: 15, media_seekable: true,
    media_has_video: false,
  };
  t.mock.method(globalThis, 'fetch', async (path, options = {}) => {
    if (path.endsWith('/session')) return ok({ token: 'test' });
    if (path === '/api/v1/mpv/status') {
      await statusReady.promise;
      return ok({ state: 'ready', embedded_supported: true });
    }
    if (path === '/api/v1/computer/play') {
      return ok({ kind: 'video', duration: 60, url: '/api/v1/computer/media/' + JSON.parse(options.body).id });
    }
    if (path === '/api/v1/mpv/player/load') {
      loads.push(JSON.parse(options.body));
      await loadGate.promise;
      return ok({ active: true, running: true, position: 28, duration: 60, seekable,
        flip_h: loads.at(-1).flip_h === true });
    }
    if (path === '/api/v1/mpv/player/control') {
      const body = JSON.parse(options.body);
      controls.push(body);
      if (body.action === 'flip_h') {
        if (flipGate) await flipGate.promise;
        if (rejectFlip) throw new Error('MPV rejected filter');
        return ok({ flip_h: body.flipped });
      }
      return ok({});
    }
    if (path.endsWith('/media/register')) return ok({ media_id: 'test_media_1234567890', relay_url: '/api/v1/media/test_media_1234567890' });
    if (path === '/api/v1/media/test_media_1234567890') {
      return new Response('#EXTM3U\n#EXT-X-TARGETDURATION:6\n', {
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
    }
    if (path === '/api/v1/browser/action') {
      const body = JSON.parse(options.body);
      actions.push(body);
      if (body.action === 'seek') {
        if (delayedSeeks) {
          const response = Promise.withResolvers();
          delayedSeeks.push({ target: body.position, response });
          await response.promise;
        }
        browser.media_position = adjustedPosition ?? body.position;
      }
      if (body.action === 'video_flip') browser.video_flipped = body.flipped;
      if (body.action === 'pause_media') browser.playing_audio = false;
      return ok(browser);
    }
    if (path === '/api/v1/browser/state') return ok(browser);
    return ok({});
  });
  const player = await import('../src/lib/player.js');
  player.initPlayer({ loadHls: async () => null });
  t.after(async () => {
    cancelPendingBrowserSeek();
    await browserAction({ action: 'bounds' }, async () => ({
      available: false, ready: false, visible: false, playing_audio: false, url: '',
    }));
    player.stop();
    resetMpvPlaybackForTests();
    resetMpvClientForTests();
    Object.assign(globalThis, original);
  });
  const checkSkip = visible => {
    for (const el of [back, forward]) {
      assert.equal(el.hidden, !visible);
      assert.equal(el.disabled, !visible);
    }
  };
  checkSkip(false);
  assert.equal(flip.hidden, true);
  assert.equal(player.skipPlaybackBy(10), false);
  assert.equal(player.toggleVideoFlip(), false);

  await browserAction({ action: 'bounds' }, async () => browser);
  checkSkip(true);
  await t.test('Browser audio alone hides flip and rejects toggles until video appears', async () => {
    assert.equal(flip.hidden, true);
    assert.equal(player.toggleVideoFlip(), false);
    assert.ok(!actions.some(a => a.action === 'video_flip'));
    browser.media_has_video = true;
    await browserAction({ action: 'bounds' }, async () => browser);
    assert.equal(flip.hidden, false);
  });
  click(back);
  assert.equal(getBrowserState().media_position, 0);
  await settle();
  click(forward);
  assert.equal(getBrowserState().media_position, 10);
  await settle();
  click(forward);
  await settle();
  assert.deepEqual(actions.filter(a => a.action === 'seek').map(a => a.position), [0, 10, 15]);
  await t.test('three Browser skips preserve exact pending targets across delayed replies', async () => {
    delayedSeeks = [];
    Object.assign(browser, { media_position: 20, media_duration: 90 });
    await browserAction({ action: 'bounds' }, async () => browser);
    click(forward);
    await settle();
    click(forward);
    browser.media_paused = false;
    await fetchBrowserState(async () => ({ ...browser, media_position: 21 }));
    assert.equal(getBrowserTimeline().position, 40);
    delayedSeeks[0].response.resolve();
    await settle();
    assert.equal(getBrowserTimeline(Date.now() + 2000).position, 40);
    click(forward);
    delayedSeeks[1].response.resolve();
    await settle();
    assert.equal(getBrowserState().media_position, 50);
    browser.media_paused = true;
    delayedSeeks[2].response.resolve();
    await settle();
    assert.deepEqual(delayedSeeks.map(s => s.target), [30, 40, 50]);
    assert.equal(getBrowserTimeline().position, 50);
    delayedSeeks = null;
  });
  await t.test('the final Browser acknowledgment becomes the origin of the next skip', async () => {
    browser.media_position = 20;
    await browserAction({ action: 'bounds' }, async () => browser);
    adjustedPosition = 25;
    click(forward);
    await settle();
    assert.equal(getBrowserTimeline().position, 25);
    adjustedPosition = undefined;
    click(forward);
    await settle();
    assert.deepEqual(actions.filter(a => a.action === 'seek').slice(-2).map(a => a.position), [30, 35]);
  });
  await t.test('a rejected final seek lets the next poll correct the timeline', async () => {
    seekBrowserMedia(45, { immediate: true }, async () => { throw new Error('seek failed'); });
    await settle();
    await fetchBrowserState(async () => ({ ...browser, media_position: 32 }));
    assert.equal(getBrowserTimeline().position, 32);
  });
  browser.media_live = true;
  await browserAction({ action: 'bounds' }, async () => browser);
  checkSkip(false);
  assert.equal(player.skipPlaybackBy(-10), false);
  click(flip);
  assert.equal(flip.getAttribute('aria-pressed'), 'true');
  assert.equal(video.classList.contains('is-flipped-x'), false);
  await settle();
  await t.test('switching to Browser audio hides Flip and clears the page mirror', async () => {
    browser.media_has_video = false;
    await browserAction({ action: 'bounds' }, async () => browser);
    assert.equal(flip.hidden, true);
    assert.equal(flip.getAttribute('aria-pressed'), 'false');
    await settle();
    assert.equal(browser.video_flipped, false);
    assert.equal(getBrowserState().video_flipped, false);
    browser.media_has_video = true;
    await browserAction({ action: 'bounds' }, async () => browser);
    click(flip);
    await settle();
  });
  click(elements['player-stop']);
  await settle();
  assert.equal(getBrowserState().video_flipped, false);
  assert.deepEqual(actions.filter(a => a.action === 'video_flip').map(a => a.flipped), [true, false, true, false]);
  assert.equal(flip.hidden, true);

  const play = type => player.playItem({
    id: 'test:' + type, source: 'internet-archive', title: type, type, stream_kind: type,
    stream_url: 'https://media.example/test.' + (type === 'video' ? 'mp4' : 'mp3'),
  });
  const playTv = async () => {
    video.canPlayType = () => 'maybe';
    await player.playItem({ id: 'iptv-org:test', source: 'iptv-org', title: 'Live TV', type: 'tv',
      _extra: { streamCandidates: [] },
      delivery: 'live', stream_kind: 'hls', stream_url: 'https://media.example/live.m3u8' });
    assert.equal(video.paused, false);
    Object.assign(video, { duration: Infinity, videoWidth: 1280, videoHeight: 720, readyState: 2 });
    video.emit('loadedmetadata');
    video.emit('loadeddata');
    checkSkip(false);
    assert.equal(flip.hidden, false);
    assert.equal(video.hidden, false);
    assert.ok(elements['player-seek'].classList.contains('is-live'));
  };
  const checkHtmlFlip = active => {
    assert.equal(video.classList.contains('is-flipped-x'), active);
    assert.equal(video.controls, !active);
    assert.equal(flip.getAttribute('aria-pressed'), String(active));
  };
  const wheel = (deltaY, target = dock, gesture = {}) => {
    const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaY, ...gesture });
    Object.defineProperty(event, 'target', { value: target });
    dock.dispatchEvent(event);
    return event.defaultPrevented;
  };
  await t.test('fullscreen wheel leaves zoom and swipes alone and accumulates natural touchpad scroll', async () => {
    await playTv();
    const volume = elements['player-volume'];
    player.setVolume(50);
    document.fullscreenElement = dock;
    assert.equal(wheel(-100, dock, { ctrlKey: true }), false);
    assert.equal(wheel(100, dock, { deltaX: -150 }), false);
    assert.equal(volume.value, '50');
    for (let i = 0; i < 4; i++) assert.equal(wheel(1), true);
    assert.equal(volume.value, '50');
    assert.equal(wheel(96), true);
    assert.equal(volume.value, '52');
    wheel(-65);
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
    document.fullscreenElement = dock;
    wheel(-35);
    assert.equal(volume.value, '52', 'fullscreen exit clears the partial gesture');
    wheel(-65);
    assert.equal(volume.value, '50');
    wheel(75);
    player.stop();
    document.fullscreenElement = dock;
    wheel(25);
    assert.equal(volume.value, '50', 'stop discards the last partial notch');
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
  });
  await t.test('moving the playing dock to another mode clears the HUD and partial notch', async () => {
    const mode = getState().mode;
    await playTv();
    player.setVolume(50);
    assert.equal(wheel(-100), true);
    const hud = dock.children.find(node => node.className === 'video-volume-hud');
    assert.equal(hud.hidden, false);
    wheel(75);
    setMode(mode === 'library' ? 'tuner' : 'library');
    assert.equal(hud.hidden, true);
    assert.equal(wheel(25), true);
    assert.equal(elements['player-volume'].value, '52');
    wheel(75);
    assert.equal(elements['player-volume'].value, '54');
    player.stop();
    setMode(mode);
  });
  await t.test('mini IPTV wheel consumes only vertical gestures over active video', async () => {
    await playTv();
    const volume = elements['player-volume'];
    player.setVolume(70);
    player.setMuted(true);
    for (const selector of ['.picture-panel', '[role="menu"]', '[popover]', 'select']) {
      assert.equal(wheel(-120, { closest: list => list.includes(selector) }), false);
    }
    assert.equal(wheel(-120, dock, { ctrlKey: true }), false);
    assert.equal(wheel(30, dock, { deltaX: 100 }), false);
    dock.hidden = true;
    assert.equal(wheel(-120), false);
    dock.hidden = false;
    assert.equal(wheel(-120), true);
    assert.equal(volume.value, '72');
    assert.equal(player.isMuted(), false);
    const hud = dock.children.find(node => node.className === 'video-volume-hud');
    assert.equal(hud.hidden, false);
    assert.equal(hud.textContent, 'Volume 72%');
    assert.equal(wheel(3, dock, { deltaMode: 1 }), true);
    assert.equal(volume.value, '70');
    player.stop();
    assert.equal(hud.hidden, true);
    assert.equal(wheel(-120), false);
  });
  await t.test('fullscreen IPTV wheel respects menus, user volume, mute, ducking and HUD timeout', async t => {
    await playTv();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const volume = elements['player-volume'];
    player.setVolume(70);
    player.setMuted(true);
    document.fullscreenElement = dock;
    for (const selector of ['.picture-panel', '[role="menu"]', 'select']) {
      assert.equal(wheel(-1, { closest: list => list.includes(selector) }), false);
    }
    assert.equal(wheel(0), false);
    window.__worldMediaVideoWheel(1);
    assert.equal(volume.value, '70');
    assert.equal(wheel(-100), true);
    assert.equal(volume.value, '72');
    assert.equal(elements['player-mute'].getAttribute('aria-pressed'), 'false');
    assert.equal(video.muted, false);
    assert.equal(video.volume, 0.72);
    const hud = dock.children.find(node => node.className === 'video-volume-hud');
    assert.equal(hud.getAttribute('aria-hidden'), 'true');
    assert.equal(hud.textContent, 'Volume 72%');
    assert.equal(player.setCommercial(true, { immediate: true }), true);
    t.mock.timers.tick(1000);
    assert.equal(wheel(100, dock, { wheelDeltaY: -120 }), true);
    assert.equal(volume.value, '70');
    assert.equal(elements['player-volume-readout'].textContent, '70');
    assert.ok(Math.abs(video.volume - 0.28) < 1e-6);
    t.mock.timers.tick(200);
    assert.equal(hud.hidden, false);
    t.mock.timers.tick(900);
    assert.equal(hud.hidden, true);
    player.setCommercial(false, { immediate: true });
    player.setVolume(2);
    wheel(100);
    assert.equal(volume.value, '0');
    assert.equal(hud.textContent, 'Muted');
    player.setVolume(99);
    wheel(-100);
    assert.equal(volume.value, '100');
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
    assert.equal(hud.hidden, true);
    player.stop();
  });
  await t.test('live IPTV mirrors independently of Browser, seekability, mode and dock fullscreen', async () => {
    const mode = getState().mode;
    setMode('library');
    await playTv();
    checkHtmlFlip(false);
    click(flip);
    checkHtmlFlip(true);
    assert.equal(fullscreenFlip.hidden, true);
    setMode('tuner');
    video.classList.add('video-fit-fill');
    video.emit('resize');
    checkHtmlFlip(true);
    document.fullscreenElement = dock;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
    assert.equal(fullscreenFlip.hidden, false);
    assert.equal(fullscreenFlip.getAttribute('aria-pressed'), 'true');
    saveSettings({ showVideoFlipButton: false });
    assert.equal(fullscreenFlip.hidden, true);
    saveSettings({ showVideoFlipButton: true });
    assert.equal(fullscreenFlip.hidden, false);
    click(fullscreenFlip);
    checkHtmlFlip(false);
    click(fullscreenFlip);
    video.emit('loadedmetadata');
    checkHtmlFlip(true);
    assert.ok(video.classList.contains('video-fit-fill'));
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
    assert.equal(fullscreenFlip.hidden, true);
    setMode('now-playing');
    checkHtmlFlip(true);
    assert.equal(controls.length, 0);
    video.classList.remove('video-fit-fill');
    player.stop();
    checkHtmlFlip(false);
    setMode(mode);
    Object.assign(video, { duration: NaN, videoWidth: 0, videoHeight: 0, readyState: 0 });
  });
  await play('video');
  checkSkip(false);
  video.duration = 60;
  video.currentTime = 12;
  video.seekable = { length: 0 };
  video.emit('durationchange');
  checkSkip(false);
  assert.equal(player.skipPlaybackBy(10), false);
  video.seekable = { length: 1, start: () => 0, end: () => 60 };
  video.emit('progress');
  checkSkip(true);
  for (const bad of [0, NaN, Infinity, '10']) assert.equal(player.skipPlaybackBy(bad), false);
  click(back);
  assert.equal(video.currentTime, 2);
  click(back);
  assert.equal(video.currentTime, 0);
  click(forward);
  assert.equal(video.currentTime, 10);
  assert.equal(flip.hidden, false);
  await t.test('flipped HTML video keeps active cues upright and restores native controls', () => {
    track.mode = 'showing';
    track.activeCues = [{ text: '<img src=x>' }];
    click(flip);
    assert.equal(video.controls, false);
    assert.equal(track.mode, 'hidden');
    assert.equal(overlay.hidden, false);
    assert.equal(overlay.children[0].textContent, '<img src=x>');
    video.textTracks.dispatchEvent(new Event('change'));
    track.activeCues = [{ text: 'Second' }, { text: 'Third' }];
    track.dispatchEvent(new Event('cuechange'));
    assert.deepEqual(overlay.children.map(line => line.textContent), ['Second', 'Third']);
    click(flip);
    assert.equal(video.controls, true);
    assert.equal(track.mode, 'showing');
    assert.equal(overlay.hidden, true);
    assert.equal(overlay.children.length, 0);
    click(flip);
  });
  assert.equal(video.classList.contains('is-flipped-x'), true);
  assert.equal(flip.getAttribute('aria-pressed'), 'true');
  assert.equal(flip.getAttribute('aria-label'), 'Flip video horizontally: On');
  await t.test('flipped clicks leave playback alone at any interval and Space toggles once', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const delay of [350, 600, 1200]) {
      click(video);
      t.mock.timers.tick(delay);
      assert.equal(video.paused, false);
      video.dispatchEvent(Object.assign(new Event('click'), { detail: 2 }));
      video.emit('dblclick');
      t.mock.timers.tick(delay);
      assert.equal(video.paused, false);
    }
    Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 4 });
    video.emit('loadedmetadata');
    video.emit('playing');
    video.currentTime += 1;
    video.emit('timeupdate');
    t.mock.timers.tick(500);
    const space = (target, key, repeat = false) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat });
      Object.defineProperty(event, 'target', { value: target });
      documentEvents.dispatchEvent(event);
      assert.ok(event.defaultPrevented);
    };
    space(dock, ' ');
    await settle();
    assert.equal(video.paused, true);
    space(dock, ' ', true);
    await settle();
    assert.equal(video.paused, true);
    space(video, 'Spacebar');
    await settle();
    assert.equal(video.paused, false);
  });
  await t.test('a flipped source change forgets old captions and mirrors new tracks only', async () => {
    track.mode = 'showing';
    video.textTracks.dispatchEvent(new Event('change'));
    assert.equal(track.mode, 'hidden');
    assert.equal(overlay.hidden, false);
    await player.playItem({ id: 'test:second', source: 'internet-archive', title: 'Second',
      type: 'video', stream_kind: 'video', stream_url: 'https://media.example/second.mp4' });
    video.emit('loadedmetadata');
    track.dispatchEvent(new Event('cuechange'));
    assert.equal(track.mode, 'disabled');
    assert.equal(overlay.hidden, true);
    assert.equal(overlay.children.length, 0);
    const next = Object.assign(new EventTarget(), {
      kind: 'subtitles', mode: 'showing', activeCues: [{ text: 'New cue' }],
    });
    Object.assign(video.textTracks, { length: 2, 1: next });
    video.textTracks.dispatchEvent(Object.assign(new Event('addtrack'), { track: next }));
    assert.equal(next.mode, 'hidden');
    assert.deepEqual(overlay.children.map(line => line.textContent), ['New cue']);
    assert.equal(track.mode, 'disabled');
  });
  saveSettings({ showVideoFlipButton: false });
  assert.equal(flip.hidden, true);
  checkSkip(true);
  saveSettings({ showSkipButtons: false, showVideoFlipButton: true });
  checkSkip(false);
  assert.equal(flip.getAttribute('aria-pressed'), 'true');
  saveSettings({ showSkipButtons: true });
  checkSkip(true);
  video.duration = Infinity;
  video.emit('durationchange');
  checkSkip(false);
  assert.equal(player.skipPlaybackBy(10), false);
  assert.equal(flip.hidden, false);
  await play('audio');
  assert.equal(video.classList.contains('is-flipped-x'), false);
  assert.equal(flip.hidden, true);
  audio.duration = 30;
  audio.currentTime = 28;
  audio.emit('durationchange');
  checkSkip(true);
  click(forward);
  assert.equal(audio.currentTime, 30);
  click(back);
  assert.equal(audio.currentTime, 20);
  await play('video');
  track.mode = 'showing';
  assert.equal(player.toggleVideoFlip(), true);
  assert.equal(track.mode, 'hidden');
  await t.test('abandoning a buffering video clears mirrored cues before another source starts', async () => {
    assert.equal(overlay.hidden, false);
    video.readyState = 0;
    video.videoWidth = 0;
    let atReset;
    video.addEventListener('emptied', () => {
      atReset = [track.mode, overlay.hidden, overlay.children.length];
    }, { once: true });
    await player.togglePlay();
    assert.deepEqual(atReset, ['disabled', true, 0], 'old cues are gone before the source is cleared');
    assert.equal(track.mode, 'disabled');
    assert.equal(overlay.hidden, true);
    track.dispatchEvent(new Event('cuechange'));
    assert.equal(overlay.children.length, 0);
    player.stop();
  });
  assert.equal(video.controls, true);
  assert.equal(track.mode, 'disabled');
  assert.equal(overlay.hidden, true);
  track.dispatchEvent(new Event('cuechange'));
  assert.equal(overlay.children.length, 0);
  checkSkip(false);
  assert.equal(flip.hidden, true);
  assert.equal(flip.getAttribute('aria-pressed'), 'false');
  assert.equal(video.classList.contains('is-flipped-x'), false);

  const movie = key => makeComputerItem({ id: key.repeat(24), kind: 'video', ext: 'mkv', title: key });
  await t.test('locking during an MPV decision preserves active non-Computer playback and cancels the load', async () => {
    await play('audio');
    const lock = { v: 1, salt: '11'.repeat(16), hash: '22'.repeat(32) };
    saveSettings({ computerMediaLock: lock });
    markComputerMediaUnlocked(lock);
    resetMpvClientForTests();
    const status = refreshMpvStatus();
    const waiting = player.playItem(movie('c'));
    await settle();
    assert.equal(getState().currentItem.id, 'test:audio');
    assert.equal(getState().startingVideoId, movie('c').id);
    lockComputerMediaNow();
    assert.equal(getState().startingVideoId, null);
    statusReady.resolve();
    await Promise.all([status, waiting]);
    assert.equal(loads.length, 0);
    assert.equal(getState().currentItem.id, 'test:audio');
    saveSettings({ computerMediaLock: null });
    player.stop();
  });
  const opening = player.playItem(movie('a'));
  await settle();
  assert.equal(loads.length, 1);
  assert.equal(Object.hasOwn(loads[0], 'flip_h'), false);
  assert.equal(flip.hidden, false);
  click(flip);
  loadGate.resolve();
  await opening;
  await settle();
  assert.ok(controls.some(c => c.action === 'flip_h' && c.flipped === true));
  checkSkip(true);
  click(back);
  click(back);
  await settle();
  assert.equal(controls.filter(c => c.action === 'seek').at(-1).seconds, 8);
  await t.test('a fullscreen MPV replacement adopts the latest user volume and mute after loading', async () => {
    player.setVolume(50);
    player.setMuted(true);
    await settle();
    document.fullscreenElement = dock;
    loadGate = Promise.withResolvers();
    const replacing = player.playItem(movie('b'));
    await settle();
    assert.equal(loads[1].volume, 50);
    assert.equal(loads[1].muted, true);
    const before = controls.length;
    const changes = () => controls.slice(before).filter(c => ['volume', 'mute'].includes(c.action));
    window.__worldMediaVideoWheel(2);
    window.__worldMediaVideoWheel(-1);
    assert.equal(elements['player-volume'].value, '52');
    assert.equal(player.isMuted(), false);
    await settle();
    assert.deepEqual(changes(), []);
    loadGate.resolve();
    await replacing;
    await settle();
    assert.deepEqual(changes(), [
      { action: 'volume', value: 52 }, { action: 'mute', muted: false },
    ]);
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
  });
  assert.equal(loads[1].flip_h, true);
  assert.equal(flip.getAttribute('aria-pressed'), 'true');
  click(flip);
  await settle();
  assert.ok(controls.some(c => c.action === 'flip_h' && c.flipped === false));
  await t.test('the native wheel bridge adjusts docked and fullscreen MPV by two per notch', async () => {
    const volume = elements['player-volume'];
    player.setVolume(75);
    player.setMuted(true);
    await settle();
    const start = controls.length;
    dock.hidden = true;
    window.__worldMediaVideoWheel(-2);
    assert.equal(volume.value, '75');
    dock.hidden = false;
    window.__worldMediaVideoWheel(-2);
    assert.equal(volume.value, '71');
    assert.equal(player.isMuted(), true);
    const hud = dock.children.find(node => node.className === 'video-volume-hud');
    assert.equal(hud.textContent, 'Muted');
    window.__worldMediaVideoWheel(1);
    assert.equal(volume.value, '73');
    assert.equal(hud.textContent, '73%');
    assert.equal(hud.hidden, false);
    assert.equal(player.isMuted(), false);
    document.fullscreenElement = dock;
    window.__worldMediaVideoWheel(1);
    assert.equal(hud.textContent, 'Volume 75%');
    await settle();
    assert.deepEqual(controls.slice(start).filter(c => ['volume', 'mute'].includes(c.action)), [
      { action: 'volume', value: 71 }, { action: 'volume', value: 73 }, { action: 'mute', muted: false },
      { action: 'volume', value: 75 },
    ]);
    document.fullscreenElement = null;
    documentEvents.dispatchEvent(new Event('fullscreenchange'));
  });
  await t.test('rapid MPV flips wait for the active request and send only the last target', async () => {
    const start = controls.length;
    const sent = () => controls.slice(start).filter(c => c.action === 'flip_h').map(c => c.flipped);
    flipGate = Promise.withResolvers();
    click(flip);
    await settle();
    for (let i = 0; i < 31; i++) click(flip);
    await settle();
    assert.deepEqual(sent(), [true]);
    assert.equal(flip.getAttribute('aria-pressed'), 'false');
    const first = flipGate;
    flipGate = Promise.withResolvers();
    first.resolve();
    await settle();
    assert.deepEqual(sent(), [true, false]);
    assert.equal(flip.getAttribute('aria-pressed'), 'false');
    flipGate.resolve();
    flipGate = null;
    await settle();
    assert.equal(getMpvSnapshot().flip_h, false);
  });
  await t.test('rejected MPV flip restores the last confirmed button state', async () => {
    rejectFlip = true;
    click(flip);
    assert.equal(flip.getAttribute('aria-pressed'), 'true');
    await settle();
    assert.equal(getMpvSnapshot().flip_h, false);
    assert.equal(flip.getAttribute('aria-pressed'), 'false');
  });
  await t.test('MPV and IPTV transfer flip intent without leaking native replies or placeholder styles', async () => {
    rejectFlip = false;
    flipGate = Promise.withResolvers();
    click(flip);
    await settle();
    assert.equal(video.classList.contains('is-flipped-x'), false);
    await playTv();
    checkHtmlFlip(true);
    assert.equal(elements.app.classList.contains('is-mpv'), false);
    click(flip);
    flipGate.resolve();
    flipGate = null;
    await settle();
    checkHtmlFlip(false);
    click(flip);
    await player.playItem(movie('e'));
    assert.equal(loads.at(-1).flip_h, true);
    assert.equal(flip.getAttribute('aria-pressed'), 'true');
    assert.equal(video.classList.contains('is-flipped-x'), false);
    assert.equal(video.controls, true);
    await playTv();
    checkHtmlFlip(true);
    click(flip);
    checkHtmlFlip(false);
  });
  await t.test('HTML5 PC video flips on the reused IPTV element with MPV disabled', async () => {
    const before = loads.length;
    saveSettings({ useMpvForLocalVideo: false });
    try {
      await player.playItem(movie('f'));
      assert.match(video.src, /computer\/media\/f{24}/);
      assert.equal(loads.length, before);
      click(flip);
      video.emit('loadedmetadata');
      checkHtmlFlip(true);
      await playTv();
      checkHtmlFlip(true);
      click(flip);
      checkHtmlFlip(false);
    } finally {
      saveSettings({ useMpvForLocalVideo: true });
    }
  });
  seekable = false;
  await player.playItem(movie('d'));
  checkSkip(false);
  assert.equal(elements['player-seek'].disabled, true);
  assert.equal(player.getCurrentPlaybackPosition().seekable, false);
  assert.equal(player.seekToPosition(40), false);
  await t.test('Now Playing disables the wide waveform for unseekable MPV video', async t => {
    const { mountNowPlaying } = await import('../src/modes/now-playing.js');
    const { fakeMotion, fakeResizeObserverWin } = await import('./helpers/visualizer-fakes.js');
    class Node extends FakeElement {
      replaceChildren(...nodes) { this.children = nodes; }
      append(...nodes) { this.children.push(...nodes); }
      getBoundingClientRect() { return { width: 640, height: 40, left: 0, top: 0 }; }
    }
    const pointerTarget = t.mock.fn(() => 45);
    const seekToPosition = t.mock.fn();
    const view = mountNowPlaying(new Node(), {
      doc: { ...document, createElement: tag => new Node('', tag) },
      win: fakeResizeObserverWin(fakeMotion(false)),
      getSettings: () => ({ nowPlayingWideWaveform: true }),
      getCurrentItem: player.getCurrentItem, getPlaybackPosition: player.getCurrentPlaybackPosition,
      getMode: () => 'now-playing', seekToPosition,
      createWaveform: () => ({ setItem() {}, setBookmarks() {}, setState() {}, destroy() {}, pointerTarget }),
      createMeter: () => ({ setMuted() {}, setAppearance() {}, destroy() {} }),
      bindSongStar: () => ({ sync() {}, destroy() {} }),
      attachBackdrop: () => () => {}, resolveArtwork: async () => null,
    });
    t.after(() => view.destroy());
    const { wfSeek, wfCurrent } = view.parts;
    assert.equal(wfSeek.disabled, true);
    assert.equal(wfCurrent.textContent, '0:28');
    wfSeek.classList.add('is-waveform');
    wfSeek.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 1, clientX: 480 }));
    wfSeek.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
    wfSeek.dispatchEvent(new Event('input'));
    wfSeek.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 1 }));
    assert.equal(pointerTarget.mock.callCount(), 0);
    assert.equal(seekToPosition.mock.callCount(), 0);
    assert.equal(getMpvScrubPosition(), null);
    assert.equal(wfCurrent.textContent, '0:28');
  });
  assert.equal(player.skipPlaybackBy(10), false);
  player.stop();
  await settle();
  checkSkip(false);
  assert.equal(flip.hidden, true);
});
