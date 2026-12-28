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

// Keep tab markup in display order for tests that inspect individual sections.
const settingsFiles = [
  'src/lib/settings.js',
  ...['appearance', 'playback', 'content', 'tools', 'storage', 'about']
    .map(name => 'src/lib/settings/tabs/' + name + '.js'),
  ...['mpv-section', 'computer-lock-ui', 'precache', 'updates', 'cache-clear', 'processor']
    .map(name => 'src/lib/settings/' + name + '.js'),
];

const nowPlayingFiles = [
  'src/modes/now-playing.js',
  ...['format', 'recent', 'track-info', 'artwork', 'wiki', 'book', 'wide-waveform', 'meter-stylizer']
    .map(name => 'src/modes/now-playing/' + name + '.js'),
];

const libraryRenderFiles = [
  'src/modes/library/render.js',
  ...['filtering', 'card', 'favorite-reorder', 'windowing', 'status']
    .map(name => 'src/modes/library/' + name + '.js'),
];

export function readSettingsSource() {
  return readFiles(settingsFiles);
}

export function readSettingsSourceSync() {
  return readFilesSync(settingsFiles);
}

export function readNowPlayingSource() {
  return readFiles(nowPlayingFiles);
}

export function readNowPlayingSourceSync() {
  return readFilesSync(nowPlayingFiles);
}

export function readLibraryRenderSource() {
  return readFiles(libraryRenderFiles);
}

export function readLibraryRenderSourceSync() {
  return readFilesSync(libraryRenderFiles);
}

const computerFiles = [
  'src/modes/computer.js',
  ...['surface', 'lock-gate', 'drag-drop', 'play-feedback', 'catalog-view',
    'browse', 'folder-rename', 'groups', 'folder-browser', 'book-page', 'video-pages']
    .map(name => 'src/modes/computer-' + name + '.js'),
];

export function readComputerSource() {
  return readFiles(computerFiles);
}

export function readComputerSourceSync() {
  return readFilesSync(computerFiles);
}
