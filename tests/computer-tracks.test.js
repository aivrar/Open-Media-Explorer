import test from 'node:test';
import assert from 'node:assert/strict';

import { computerHlsConfig } from '../src/lib/computer-play.js';
import { getState } from '../src/lib/state.js';
import { bindComputerTracks } from '../src/lib/computer-tracks.js';
import { createFakeDocument, FakeElement } from './helpers/fake-dom.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(String(key)) ?? null,
    setItem: (key, value) => values.set(String(key), String(value)),
    removeItem: (key) => values.delete(String(key)),
  };
}

function createTrackHarness({ viewportWidth = 1280, viewportHeight = 800, barTop = 726, buttonTop = 745 } = {}) {
  const bar = new FakeElement('player-bar', 'footer');
  const subBtn = new FakeElement('player-subtitles', 'button');
  const subMenu = new FakeElement('player-subtitles-menu', 'div');
  const audBtn = new FakeElement('player-audio', 'button');
  const audMenu = new FakeElement('player-audio-menu', 'div');
  const video = new FakeElement('video-el', 'video');
  video.hidden = true;
  video.textTracks = new EventTarget();

  const doc = createFakeDocument([bar, subBtn, subMenu, audBtn, audMenu, video]);
  const events = new EventTarget();
  doc.addEventListener = events.addEventListener.bind(events);
  doc.dispatchEvent = events.dispatchEvent.bind(events);
  const view = new EventTarget();
  doc.defaultView = view;
  doc.documentElement.clientWidth = viewportWidth;
  doc.documentElement.clientHeight = viewportHeight;

  const baseCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = baseCreate(tag);
    el.append = (...children) => el.children.push(...children);
    el.focus = () => { doc.activeElement = el; };
    el.click = () => el.dispatchEvent(new Event('click'));
    return el;
  };

  bar.getBoundingClientRect = () => ({
    left: 0, top: barTop, right: viewportWidth, bottom: viewportHeight,
    width: viewportWidth, height: viewportHeight - barTop,
  });

  const makeRect = (left, top, width, height) => ({
    left, top, right: left + width, bottom: top + height, width, height,
  });

  subBtn.title = 'Subtitles (C)';
  audBtn.title = 'Audio';
  subBtn.getBoundingClientRect = () => makeRect(540, buttonTop, 92, 36);
  audBtn.getBoundingClientRect = () => makeRect(640, buttonTop, 74, 36);
  subMenu.getBoundingClientRect = () => makeRect(540, 500, 180, 160);
  audMenu.getBoundingClientRect = () => makeRect(640, 320, 380, 320);

  for (const el of [subBtn, subMenu, audBtn, audMenu, video]) {
    el.ownerDocument = doc;
    el.focus = () => { doc.activeElement = el; };
  }
  for (const btn of [subBtn, audBtn]) {
    btn.closest = (selector) => (selector === '#player-bar' ? bar : null);
  }
  for (const menu of [subMenu, audMenu]) {
    menu.open = false;
    menu.matches = (selector) => selector === ':popover-open' && menu.open;
    menu.showPopover = () => { menu.open = true; menu.dispatchEvent(new Event('toggle')); };
    menu.hidePopover = () => { menu.open = false; menu.dispatchEvent(new Event('toggle')); };
    menu.replaceChildren = (...rows) => { menu.children = rows; };
  }

  const chosenAudio = [];
  const messages = [];
  const tracks = bindComputerTracks(video, (id) => doc.getElementById(id), {
    chooseAudio: (value) => chosenAudio.push(value),
    showMessage: (msg) => messages.push(msg),
  });

  return { doc, view, bar, subBtn, subMenu, audBtn, audMenu, video, tracks, chosenAudio, messages };
}

test('C cycles MPV subtitle tracks and Off, while Visualizer and dialogs keep the key', t => {
  const { doc, tracks } = createTrackHarness();
  const state = getState();
  const mode = state.mode;
  t.after(() => { state.mode = mode; });
  const ids = [];
  tracks.setMpvTracks({ subtitle_tracks: [{ id: 4 }, { id: 9 }] }, { onSubtitle: id => ids.push(id) });
  const press = () => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'C' });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  };
  state.mode = 'visualizer';
  assert.equal(press(), false);
  state.mode = 'library';
  for (const target of ['dialog[open]', '.layout-popover', '#eq-overlay']) {
    doc.querySelector = selector => selector.includes(target) ? {} : null;
    assert.equal(press(), false);
  }
  doc.querySelector = () => null;
  for (let n = 0; n < 3; n++) assert.equal(press(), true);
  assert.deepEqual(ids, [4, 9, false]);
});

test('Issue 6: Subtitles and Audio popovers clear the #player-bar top border with an 8 px gap', (t) => {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  t.after(() => {
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete globalThis.localStorage;
  });

  const { subMenu, audMenu, tracks } = createTrackHarness({
    viewportWidth: 1280, viewportHeight: 800, barTop: 726, buttonTop: 745,
  });

  tracks.update('film-1', 'fp-1', {
    subtitles: [
      { key: 'en', label: 'English', language: 'en' },
      { key: 'es', label: 'Spanish', language: 'es' },
    ],
    audio_tracks: [
      { index: 0, label: 'Track 1: English (Stereo Mix) (Stereo AC-3)', selected: true },
      { index: 1, label: 'English: Commentary by Cast (Stereo AC-3)', selected: false },
    ],
  });

  for (const menu of [subMenu, audMenu]) {
    menu.showPopover();
    const bottomPx = parseFloat(menu.style.bottom);
    const menuBottom = 800 - bottomPx;
    assert.ok(menuBottom <= 726 - 8, `${menu.id} bottom (${menuBottom}) must be <= barTop - 8 (718)`);
    assert.equal(menuBottom, 718);
    assert.equal(menu.style.maxHeight, '706px');
  }

  // Horizontal clamping when trigger sits near right edge of viewport.
  audMenu.hidePopover();
  const wide = createTrackHarness({ viewportWidth: 900, viewportHeight: 700, barTop: 626, buttonTop: 644 });
  wide.audBtn.getBoundingClientRect = () => ({ left: 810, top: 644, right: 884, bottom: 680, width: 74, height: 36 });
  wide.audMenu.getBoundingClientRect = () => ({ left: 0, top: 0, right: 420, bottom: 300, width: 420, height: 300 });
  wide.tracks.update('film-2', 'fp-2', {
    subtitles: [],
    audio_tracks: [
      { index: 0, label: 'English (5.1 AC-3)', selected: true },
      { index: 1, label: 'English: Director Commentary (Stereo AC-3)', selected: false },
    ],
  });
  wide.audMenu.showPopover();
  assert.equal(wide.audMenu.style.left, '472px');
  assert.equal(700 - parseFloat(wide.audMenu.style.bottom), 618);
});

test('Issue 6: Audio track menu numbers every row cleanly and avoids redundant Track N: prefix', (t) => {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  t.after(() => {
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete globalThis.localStorage;
  });

  const { subMenu, audMenu, tracks, chosenAudio } = createTrackHarness();

  tracks.update('film-commentary', 'fp-commentary', {
    subtitles: [{ key: 'en', label: 'English', language: 'en' }],
    audio_tracks: [
      { index: 0, label: 'Track 1: English (Stereo Mix) (Stereo AC-3)', selected: true },
      { index: 1, label: 'English: Commentary by Director and Producer (Stereo AC-3)', selected: false },
      { index: 2, label: 'Track 3 (Stereo AC-3)', selected: false },
      { index: 3, label: 'English: Isolated Score (Stereo AC-3)', selected: false },
    ],
  });

  assert.equal(audMenu.classList.contains('is-numbered'), true);
  assert.equal(subMenu.classList.contains('is-numbered'), false);
  assert.equal(audMenu.children.length, 4);

  const numbers = audMenu.children.map((row) => row.children.find((el) => el.className === 'player-track-num')?.textContent);
  assert.deepEqual(numbers, ['1.', '2.', '3.', '4.']);
  assert.deepEqual(audMenu.children.map((row) => row.dataset.trackNumber), ['1', '2', '3', '4']);

  // First child stays the label text so existing contracts remain intact; redundant "Track 1: " is trimmed
  // while "Track 3 (Stereo AC-3)" (without a separate title) stays intact.
  assert.deepEqual(audMenu.children.map((row) => row.children[0].textContent), [
    'English (Stereo Mix) (Stereo AC-3)',
    'English: Commentary by Director and Producer (Stereo AC-3)',
    'Track 3 (Stereo AC-3)',
    'English: Isolated Score (Stereo AC-3)',
  ]);
  // Selection checkmark stays on the last child.
  assert.equal(audMenu.children[0].children.at(-1).textContent, '\u2713');
  assert.equal(audMenu.children[1].children.at(-1).textContent, '');

  // Clicking a numbered audio row still chooses the track and closes the popover.
  audMenu.showPopover();
  audMenu.children[1].click();
  assert.deepEqual(chosenAudio, [1]);
  assert.equal(audMenu.open, false);
});

test('Issue 6: computerHlsConfig disables hls.js text-track controllers for external Computer subtitles', () => {
  class StubLoader {}
  const cfg = computerHlsConfig({ DefaultConfig: { loader: StubLoader } }, 15);
  assert.equal(cfg.startPosition, 15);
  assert.equal(cfg.renderTextTracksNatively, false);
  assert.equal(cfg.enableWebVTT, false);
  assert.equal(cfg.enableCEA708Captions, false);
  assert.equal(cfg.enableIMSC1, false);
});

test('Issue 6: attachTrack ignores spurious textTracks change events during attach and disables stale tracks', async (t) => {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('/api/v1/session')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { token: 'test-token' } }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => 'WEBVTT\n\n00:01.000 --> 00:02.000\nHey, Saber!\n',
    };
  };
  t.after(() => {
    globalThis.fetch = prevFetch;
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete globalThis.localStorage;
  });

  const harness = createTrackHarness();
  const { doc, video, subMenu, tracks, messages } = harness;

  // Build an array-like TextTrackList EventTarget with a stale showing caption track
  // from a prior online stream whose mode setter dispatches a change event.
  const trackList = [];
  const textTracks = new EventTarget();
  Object.defineProperty(textTracks, 'length', { configurable: true, get: () => trackList.length });
  function registerTextTrack(tt) {
    const idx = trackList.length;
    trackList.push(tt);
    Object.defineProperty(textTracks, idx, { configurable: true, enumerable: true, get: () => trackList[idx] });
  }
  function makeTextTrack(kind, initialMode) {
    let mode = initialMode;
    return {
      kind,
      get mode() { return mode; },
      set mode(next) {
        if (mode === next) return;
        mode = next;
        textTracks.dispatchEvent(new Event('change'));
      },
    };
  }
  const staleCaptions = makeTextTrack('captions', 'showing');
  const staleMetadata = makeTextTrack('metadata', 'hidden');
  registerTextTrack(staleCaptions);
  registerTextTrack(staleMetadata);

  // Rebind tracks with our rich TextTrackList.
  video.textTracks = textTracks;
  const bound = bindComputerTracks(video, (id) => doc.getElementById(id), {
    chooseAudio: () => {},
    showMessage: (msg) => messages.push(msg),
  });

  const baseCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = baseCreate(tag);
    if (tag === 'track') {
      el.track = makeTextTrack('subtitles', 'disabled');
      el.remove = () => {
        const i = video.children.indexOf(el);
        if (i >= 0) video.children.splice(i, 1);
      };
    }
    return el;
  };
  video.appendChild = (child) => {
    video.children.push(child);
    if (child.tagName === 'TRACK' && child.track) {
      registerTextTrack(child.track);
      // Simulate Chromium firing textTracks change during appendChild before mode='showing' is applied.
      textTracks.dispatchEvent(new Event('change'));
    }
    return child;
  };

  bound.update('film-sub', 'fp-sub', {
    subtitles: [{ key: 'e3', label: 'English', language: 'en' }],
    audio_tracks: [],
  });
  bound.attach();

  // Select English in the Subtitles menu.
  subMenu.showPopover();
  subMenu.children[1].click();
  assert.equal(subMenu.open, false);

  // Let async fetchSubtitle settle.
  for (let i = 0; i < 10 && video.children.length === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  assert.equal(video.children.length, 1);
  const attached = video.children[0];
  assert.equal(attached.default, true);
  assert.equal(attached.track.mode, 'showing');
  assert.equal(staleCaptions.mode, 'disabled');
  assert.equal(staleMetadata.mode, 'hidden');
  assert.equal(subMenu.children[1].getAttribute('aria-checked'), 'true');
  assert.equal(subMenu.children[0].getAttribute('aria-checked'), 'false');
  assert.deepEqual(messages, []);

  // A genuine later external disable (e.g. native fullscreen controls) still deselects back to Off.
  attached.track.mode = 'disabled';
  assert.equal(subMenu.children[0].getAttribute('aria-checked'), 'true');
  assert.equal(subMenu.children[1].getAttribute('aria-checked'), 'false');
  assert.equal(video.children.length, 0);
  void tracks;
});
