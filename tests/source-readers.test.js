import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCss, readCssSync } from './helpers/read-css.js';
import { readFiles, readFilesSync, readPlayerSource, readPlayerSourceSync } from './helpers/read-module-group.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ome-source-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'nested'));
  return (name, source) => {
    const file = join(dir, name);
    writeFileSync(file, source);
    return file;
  };
}

test('CSS readers inline nested imports at each occurrence in cascade order', async t => {
  const write = fixture(t);
  write('nested/one.css', ".one {}\r\n@import '../two.css';\r\n");
  write('two.css', '.two {}\r\n');
  const file = write('index.css', '@import "./nested/one.css";\r\n.middle {}\r\n@import "two.css";\r\n');
  const expected = '.one {}\r\n.two {}\r\n.middle {}\r\n.two {}\r\n';
  assert.equal(readCssSync(file), expected);
  assert.equal(await readCss(file), expected);
});

test('CSS readers reject a cycle across relative paths', async t => {
  const write = fixture(t);
  write('nested/one.css', "@import '../index.css';");
  const file = write('index.css', "@import './nested/one.css';");
  assert.throws(() => readCssSync(file), /Circular CSS import/);
  await assert.rejects(readCss(file), /Circular CSS import/);
});

test('file groups retain caller order and the player group includes each module exactly once', async () => {
  const lib = fileURLToPath(new URL('../src/lib/', import.meta.url));
  const modules = readdirSync(lib).filter(name => name.startsWith('player-') && name.endsWith('.js')).sort();
  const files = ['src/lib/player.js', ...modules.map(name => join(lib, name))];
  const expected = ['player.js', ...modules].map(name => readFileSync(join(lib, name), 'utf8')).join('\n');
  assert.equal(await readFiles(files), expected);
  assert.equal(readFilesSync(files), expected);
  assert.equal(await readPlayerSource(), expected);
  assert.equal(readPlayerSourceSync(), expected);
});
