import { readCss } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tunerStageLayout } from '../src/modes/tuner-layout.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const block = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = [...css.matchAll(new RegExp(`(?:^|\\n|\\})${escaped} \\{([^}]*)\\}`, 'g'))].at(-1);
  assert.ok(match, `no rule for ${selector}`);
  return match[1];
};
test('station names cannot stretch the fixed-size list rows', async () => {
  const css = await read('src/styles/tuner.css');
  const pill = block(css, '.station-pill');
  assert.match(pill, /width: 100%;\s*height: var\(--station-row-height\);/);
  assert.match(pill, /line-height: var\(--card-name-line, 15px\);/);
  assert.match(block(css, '.tuner-station-name'), /-webkit-line-clamp: 2;/);
  assert.match(block(css, '.station-pill small'), /white-space: nowrap;/);
});

test('the caption sits below the list without sizing the dial row', async () => {
  const css = await read('src/styles/tuner.css');
  const caption = block(css, '.tuner-list-caption');
  assert.match(caption, /position: absolute;/);
  assert.match(caption, /line-height: 16px;/);
  assert.match(caption, /-webkit-line-clamp: 2;/);
  assert.doesNotMatch(caption, /white-space: nowrap;/);
});

test('the dial is still sized from its stage, which the other rows no longer change', async () => {
  const css = await read('src/styles/tuner.css');
  assert.match(css, /\.tuner-root \{\s+display: grid;\s+grid-template-rows: auto minmax\(0, 1fr\);/);
  assert.match(block(css, '.tuner-dial'), /position: absolute;/);
  // The knob text is laid over the dial and cannot change its size.
  assert.match(block(css, '.tuner-frequency'), /position: absolute;/);
  assert.match(block(css, '.tuner-frequency .station-name'), /-webkit-line-clamp: 2;[\s\S]*overflow: hidden;/);
  // The player bar's row is a fixed height, so a song title cannot move it.
  const base = await readCss('src/styles/base.css');
  assert.match(base, /#app\.has-player \{\s+grid-template-rows: auto minmax\(0, 1fr\) var\(--player-h\);/);
});

test('the stage spans both animated rows and reserves the same floor as both docks', async () => {
  const css = await read('src/styles/tuner.css');
  const host = "#view-host[data-mode='tuner']";
  assert.match(block(css, host), /grid-area: 2 \/ 1 \/ 4;/);
  assert.match(block(css, host + ' ~ :is(#player-bar, #player-bar-restore)'), /grid-area: 3 \/ 1;/);
  assert.match(block(css, '.tuner-root'), /padding-bottom: var\(--tuner-drawer-h\);/);
  const dock = block(css, host + ' ~ .video-dock:not(:fullscreen)');
  assert.match(dock, /bottom: calc\(var\(--tuner-drawer-h\) \+ var\(--tuner-picture-bottom\)\);/);
  assert.match(dock, /position-anchor: --tuner-picture;/);
  assert.match(dock, /bottom: anchor\(bottom,/);
  assert.match(block(css, '.tuner-picture-slot'), /anchor-name: --tuner-picture;/);
  assert.doesNotMatch(dock, /transition:[^;]*\b(?:bottom|left|width|height)\b/);
  const base = await readCss('src/styles/base.css');
  const mpv = block(base, '#app.has-video.is-mpv #view-host[data-mode="tuner"] ~ .video-dock:not(:fullscreen)');
  assert.match(mpv, /bottom: calc\(var\(--tuner-drawer-h\) \+ var\(--tuner-picture-bottom\) \+ max\(/);
  assert.match(mpv, /bottom: calc\(anchor\(bottom,/);
});

test('loading and hidden live status keep the same receiver row at both breakpoints', async () => {
  const css = await read('src/styles/tuner.css');
  assert.match(block(css, '.tuner-controls'), /grid-template-rows: auto 30px;/);
  assert.match(css, /@media \(max-width: 960px\) \{\s*\.tuner-controls \{\s*grid-template-rows: auto auto 30px;/);
});

test('idle, loading, picture, audio and Stop keep the same dial and tone knobs in each drawer layout', async () => {
  const css = await read('src/styles/tuner.css');
  assert.match(css, /--tuner-drawer-h: 120px;/);
  assert.equal(css.match(/--tuner-drawer-h:/g).length, 1);
  for (const [width, height] of [[710, 276], [810, 348], [1270, 439], [1430, 619], [1910, 799]]) {
    const stage = { width, height, tone: true, count: 20, keepPictureColumn: true, captionWidth: Infinity };
    const idle = tunerStageLayout(stage);
    for (const playback of [{ reserved: true }, { hasVideo: true }, { band: 'music' }, {}]) {
      const next = tunerStageLayout({ ...stage, ...playback });
      assert.deepEqual(next.dial, idle.dial);
      assert.deepEqual(next.knobs, idle.knobs);
      assert.equal(next.list?.x, idle.list?.x);
    }
  }
});

test('a hidden list on a mixed dial keeps the video column without a picture over audio', () => {
  const stage = { width: 1280, height: 485, stations: false, tone: true, keepPictureColumn: true };
  const audio = tunerStageLayout(stage);
  assert.equal(audio.picture, null);
  assert.equal(audio.placeholder, null);
  for (const playback of [{ reserved: true }, { hasVideo: true }]) {
    const tv = tunerStageLayout({ ...stage, ...playback });
    assert.ok(tv.picture);
    assert.deepEqual(tv.dial, audio.dial);
    assert.deepEqual(tv.knobs, audio.knobs);
  }
});

test('a short stage fits a large station card below the live picture and two caption lines', () => {
  const stage = { width: 710, height: 276, cardSize: 'large', keepPictureColumn: true, captionWidth: Infinity };
  const audio = tunerStageLayout(stage);
  const tv = tunerStageLayout({ ...stage, hasVideo: true });
  assert.deepEqual(tv.dial, audio.dial);
  assert.equal(tv.rows, 1);
  assert.equal(tv.list.height, tv.rowHeight);
  assert.ok(tv.list.y >= tv.picture.y + tv.picture.height);
  assert.ok(tv.caption.y + tv.caption.height <= stage.height);
});

test('the fixed receiver fits the tone labels beside the directory at every window size', () => {
  for (const [width, height] of [[720, 276], [820, 348], [1280, 439], [1440, 619], [1920, 799], [2560, 1159]]) {
    for (const cardSize of ['small', 'medium', 'large']) {
      for (const hasVideo of [false, true]) {
        const stage = { width, height, cardSize, hasVideo, count: 45, keepPictureColumn: true, captionWidth: Infinity };
        const { dial, knobs, list, picture, margin } = tunerStageLayout({ ...stage, tone: true });
        assert.equal(knobs.length, 3);
        assert.ok(dial.width >= 160);
        assert.deepEqual(list, tunerStageLayout(stage).list);
        assert.deepEqual(picture, tunerStageLayout(stage).picture);
        for (const { knob, label } of knobs) {
          assert.ok(knob.y >= dial.y + dial.height + 8);
          assert.ok(label.y >= knob.y + knob.height + 8);
          assert.ok(label.y + label.height <= height - margin + 1e-7);
          assert.ok(label.x >= 0 && label.x + label.width < list.x);
        }
      }
    }
  }
});

test('loading and empty states have the same measured viewport as station rows', async () => {
  const css = await read('src/styles/tuner.css');
  const list = block(css, '.tuner-station-list');
  assert.match(list, /position: absolute;/);
  assert.match(list, /overflow: hidden auto;/);
  assert.match(list, /scrollbar-gutter: stable;/);
  assert.match(list, /--station-scrollbar: 8px;/);
  assert.match(list, /box-sizing: content-box;/);
  assert.match(list, /padding-right: calc\(var\(--station-scrollbar\) \+ 2px\);/);
  assert.match(css, /\.tuner-station-list::-webkit-scrollbar \{\s*width: var\(--station-scrollbar\);/);
  assert.match(block(css, '.tuner-list-content'), /width: inherit;/);
  assert.match(block(css, '.tuner-empty'), /position: absolute;/);
});
