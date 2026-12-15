import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('floating frame and overlays share one height-limited intrinsic width at either video size', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const css = read('src/styles/base.css');
  const dock = css.match(/\.video-dock \{([^}]*)\}/)[1];
  const video = css.match(/\.video-dock video \{([^}]*)\}/)[1];
  assert.match(dock, /width: var\(--video-w\)/);
  assert.match(dock, /max-width: calc\(\(var\(--dock-height-limit\) - 2px\) \* var\(--picture-ratio,/);
  assert.match(video, /width: 100%;\s*height: auto;\s*max-height: var\(--dock-height-limit\)/);
  assert.match(dock, /border-radius: 10px;\s*overflow: clip/);
  assert.doesNotMatch(dock + video, /box-shadow:/);
  const player = read('src/lib/player.js');
  assert.match(player, /applyPictureAspect\(videoWidth \/ videoHeight\)/);
  assert.match(player, /setProperty\?\.\('--picture-ratio', String\(ratio\)\)/);
  const nativeDock = css.match(/\.is-mpv \.video-dock:not\(:fullscreen\) \{([^}]*)\}/)[1];
  assert.match(nativeDock, /box-sizing: content-box/);
  assert.match(nativeDock, /aspect-ratio: var\(--mpv-aspect\)/);
  assert.match(nativeDock, /border-radius: var\(--radius-lg\)/);
  assert.doesNotMatch(css, /--mpv-controls/);
  assert.match(read('src/styles/tuner.css'),
    /#view-host\[data-mode='tuner'\] ~ \.video-dock:not\(:fullscreen\) \{[^}]*max-width: none;[^}]*width: var\(--tuner-picture-width\)/);
});
