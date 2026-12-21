// Match paths only against the Computer index. Never open a playlist-supplied URL.
export function isM3uFileName(name) {
  return /\.m3u8?$/i.test(name || '');
}

const PATH_CONTROLS = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/;

function segments(path) {
  const parts = [];
  for (const part of path.replace(/\\/g, '/').toLowerCase().split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.reverse();
}

function localPath(line) {
  if (PATH_CONTROLS.test(line)) return '';
  if (/^file:/i.test(line)) {
    try {
      // An unescaped # or ? could truncate the name to a different library file.
      if (!/^file:\//i.test(line) || /[?#]/.test(line)) return '';
      const url = new URL(line);
      line = decodeURIComponent((url.hostname ? '//' + url.hostname : '') + url.pathname);
    } catch {
      return '';
    }
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(line) && !/^[a-z]:[\\/]/i.test(line)) {
    return '';
  }
  return PATH_CONTROLS.test(line) || /[\\/]$/.test(line) ? '' : line;
}

function parsePaths(text) {
  const paths = [];
  const names = new Set();
  let skipped = 0;
  for (const [line] of text.replace(/^\ufeff/, '').matchAll(/[^\r\n]+/g)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (paths.length + skipped >= 50000) {
      throw new Error('Playlist exceeds 50,000 entries. Split it into smaller files.');
    }
    const path = localPath(line);
    const parts = path && path.length <= 32767 ? segments(path) : [];
    if (!parts.length) {
      skipped++;
      continue;
    }
    paths.push(parts);
    names.add(parts[0]);
  }
  return { paths, names, skipped };
}

export function matchComputerM3u(text, libraryItems, folders = []) {
  const { paths, names, skipped } = parsePaths(text);
  const items = [];
  const missing = [];
  if (!paths.length) return { items, missing, skipped };

  const roots = new Map(folders.map(folder => [folder.id, folder.path]));
  // Only index filenames in this playlist. Walk backwards from each name
  // so even a moved folder can resolve by its longest unambiguous suffix.
  const index = new Map();
  for (const entry of libraryItems || []) {
    if (!entry.id || entry.ephemeral || entry.id.startsWith('dropped:')) continue;
    const file = entry.path || entry.rel || entry.name;
    if (!file) continue;
    const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
    if (!names.has(file.slice(slash + 1).toLowerCase())) continue;
    const root = roots.get(entry.folder);
    const path = !entry.path && root && entry.rel ? root + '/' + entry.rel : file;
    let level = index;
    for (const part of segments(path)) {
      if (!level.has(part)) level.set(part, { ref: entry.id, children: new Map() });
      const node = level.get(part);
      if (node.ref !== entry.id) node.ref = null;
      level = node.children;
    }
  }

  for (const parts of paths) {
    let level = index;
    let ref;
    for (const part of parts) {
      const node = level.get(part);
      if (!node) break;
      ref = node.ref;
      level = node.children;
    }
    if (ref) items.push({ ref });
    else missing.push(parts[0].slice(0, 160));
  }
  return { items, missing, skipped };
}
