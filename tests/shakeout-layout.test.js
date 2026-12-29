import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = name => readFileSync(new URL('../src/styles/' + name + '.css', import.meta.url), 'utf8');

test('Edit Layout moves the Tuner and both drawer states below the editor bar', () => {
  const tuner = css('tuner');
  const edit = tuner.slice(tuner.indexOf(':root[data-layout-editing="true"]'));
  assert.match(edit, /^:root\[data-layout-editing="true"\] #view-host\[data-mode='tuner'\] \{ grid-area: 3 \/ 1 \/ 5;/);
  assert.match(edit, /~ #player-bar,\s*:root\[data-layout-editing="true"\] #view-host\[data-mode='tuner'\] ~ #player-bar-restore \{ grid-area: 4 \/ 1;/);
  const explicit = tuner.match(/:root\[data-theme='light'\] \.tuner-frequency \.freq-num \{ color: (#[\da-f]+);/)[1];
  assert.ok(tuner.includes(":root:not([data-theme]) .tuner-frequency .freq-num { color: " + explicit + ";"));
});

test('reader clears the player and EQ, and active controls use theme contrast', () => {
  const reader = css('book-reader');
  assert.match(reader, /\.book-reader-backdrop\s*\{[^}]*var\(--player-h[,)]/);
  assert.ok(Number(reader.match(/\.book-reader-backdrop\s*\{[^}]*z-index: (\d+)/)[1]) < 50);
  assert.match(reader, /\.book-reader-page-btn\.is-active\s*\{[^}]*color: var\(--accent-contrast\)/);
  assert.match(css('base/video-dock'), /\.video-commercial-btn\[aria-pressed="true"\]\s*\{[^}]*color: var\(--accent-contrast\)/);
});

test('the bleed is grounded below the info plate and category drop bars have space on both sides', () => {
  const np = css('now-playing');
  assert.match(np, /\.np-info \{[^}]*position: relative;[^}]*z-index: 2;/);
  assert.match(np, /data-art-bleed='on'\]::before \{[^}]*background: var\(--np-fx-background,[^}]*box-shadow: var\(--shadow-2\)/);
  assert.doesNotMatch(np, /data-art-bleed='on'\] \.np-title/);
  assert.match(css('library'), /\.category-chips \{[^}]*padding: 2px 6px;/);
});
