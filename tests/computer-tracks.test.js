import test from 'node:test';
import assert from 'node:assert/strict';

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
