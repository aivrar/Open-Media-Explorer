import { readdirSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lib = resolve(root, 'src/lib');

function sourcePath(path) {
  return path instanceof URL ? path : resolve(root, path);
}

export async function readFiles(paths) {
  return (await Promise.all(paths.map(path => readFile(sourcePath(path), 'utf8')))).join('\n');
}

export function readFilesSync(paths) {
  return paths.map(path => readFileSync(sourcePath(path), 'utf8')).join('\n');
}

// Always put the public entry point first, then the same lexical order on
// every filesystem, independent of directory enumeration order or locale.
function playerFiles(names) {
  const modules = names.filter(name => /^player-.*\.js$/.test(name)).sort();
  return ['player.js', ...modules].map(name => resolve(lib, name));
}

export async function readPlayerSource() {
  return readFiles(playerFiles(await readdir(lib)));
}

export function readPlayerSourceSync() {
  return readFilesSync(playerFiles(readdirSync(lib)));
}
