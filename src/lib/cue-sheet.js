/**
 * Cue sheet parser (.cue). CD index frames are 75 per second:
 * startSec = MM * 60 + SS + FF / 75.
 * The parser never throws. Local files are matched by the caller.
 */

const FILE_TYPE = /^[A-Za-z0-9]+$/;

function emptySheet() {
  return { title: '', performer: '', date: '', genre: '', files: [], tracks: [] };
}

function unquote(value) {
  const text = String(value || '').trim();
  if (text[0] === '"' || text[0] === "'") {
    const end = text.lastIndexOf(text[0]);
    if (end > 0) return text.slice(1, end).trim();
  }
  return text;
}

function parseFile(rest) {
  const text = String(rest || '').trim();
  if (text[0] === '"' || text[0] === "'") {
    const end = text.lastIndexOf(text[0]);
    if (end > 0) {
      const name = text.slice(1, end);
      const type = text.slice(end + 1).trim().split(/\s+/)[0] || '';
      return { name, type };
    }
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && FILE_TYPE.test(parts[parts.length - 1])) {
    return { name: parts.slice(0, -1).join(' '), type: parts[parts.length - 1] };
  }
  return { name: text, type: '' };
}

function lastIndex(indexes, number) {
  for (let i = indexes.length - 1; i >= 0; i -= 1) {
    if (indexes[i].number === number) return indexes[i];
  }
  return null;
}

function commandOf(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return null;
  const match = /^([A-Za-z]+)\b\s*([\s\S]*)$/.exec(trimmed);
  if (!match) return null;
  return { command: match[1].toUpperCase(), rest: match[2] };
}

/** Parse a cue sheet. Non-strings, empty text, and malformed sheets return an empty sheet. */
export function parseCueSheet(text) {
  try {
    if (typeof text !== 'string') return emptySheet();
    const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    if (!source.trim()) return emptySheet();
    const sheet = emptySheet();
    const groups = [];
    let currentFile = null;
    let currentTrack = null;
    const ensureFile = (name, type) => {
      currentFile = { name, type, tracks: [] };
      groups.push(currentFile);
      currentTrack = null;
    };
    for (const line of source.split(/\r\n|\n|\r/)) {
      const parsed = commandOf(line);
      if (!parsed) continue;
      const { command, rest } = parsed;
      if (command === 'REM') {
        if (currentTrack) continue;
        const rem = /^([A-Za-z]+)\b\s*([\s\S]*)$/.exec(rest.trim());
        if (!rem) continue;
        const word = rem[1].toUpperCase();
        const value = unquote(rem[2]);
        if (!value) continue;
        if (word === 'DATE') sheet.date = value;
        else if (word === 'GENRE') sheet.genre = value;
        continue;
      }
      if (command === 'FILE') {
        const file = parseFile(rest);
        ensureFile(file.name, file.type);
        continue;
      }
      if (command === 'TRACK') {
        const match = /^(\d+)\s+(\S+)/.exec(rest.trim());
        currentTrack = null;
        if (!match) continue;
        if (!currentFile) ensureFile('', '');
        currentTrack = {
          number: Number(match[1]),
          type: match[2],
          title: '',
          performer: '',
          indexes: [],
        };
        currentFile.tracks.push(currentTrack);
        continue;
      }
      if (command === 'INDEX') {
        if (!currentTrack) continue;
        const match = /^(\d+)\s+(\d+):(\d+):(\d+)$/.exec(rest.trim());
        if (!match) continue;
        const minutes = Number(match[2]);
        const secondsPart = Number(match[3]);
        if (!Number.isSafeInteger(minutes) || secondsPart >= 60) continue;
        const seconds = minutes * 60 + secondsPart + Math.min(74, Number(match[4])) / 75;
        currentTrack.indexes.push({ number: Number(match[1]), seconds });
        continue;
      }
      if (command === 'TITLE') {
        const value = unquote(rest);
        if (currentTrack) currentTrack.title = value;
        else sheet.title = value;
        continue;
      }
      if (command === 'PERFORMER') {
        const value = unquote(rest);
        if (currentTrack) currentTrack.performer = value;
        else sheet.performer = value;
      }
    }
    for (const group of groups) {
      sheet.files.push({ name: group.name, type: group.type });
      group.tracks.forEach((track, index) => {
        const start = lastIndex(track.indexes, 1) || lastIndex(track.indexes, 0);
        if (!start || track.type.toUpperCase() !== 'AUDIO') return;
        const next = group.tracks[index + 1];
        const boundary = next ? (lastIndex(next.indexes, 0) || lastIndex(next.indexes, 1)) : null;
        const row = {
          file: group.name,
          fileType: group.type,
          number: track.number,
          title: track.title || sheet.title,
          performer: track.performer || sheet.performer,
          startSec: start.seconds,
        };
        if (boundary && boundary.seconds > start.seconds) row.endSec = boundary.seconds;
        sheet.tracks.push(row);
      });
    }
    return sheet;
  } catch (_error) {
    return emptySheet();
  }
}

export function isCueFileName(name) {
  return /\.cue$/i.test(String(name || ''));
}

/** Cue timing copied onto a playlist item or a computer queue entry. Null when absent. */
export function cueTimingFields(source) {
  if (!source || typeof source !== 'object') return null;
  const bag = source.cueStart != null || source.cueEnd != null || source.cueTitle || source.cuePerformer
    || source.cueTrack != null
    ? source
    : source._extra?.computer;
  if (!bag || typeof bag !== 'object') return null;
  const fields = {};
  if (bag.cueTitle) fields.cueTitle = String(bag.cueTitle);
  if (bag.cuePerformer) fields.cuePerformer = String(bag.cuePerformer);
  if (bag.cueAlbum) fields.cueAlbum = String(bag.cueAlbum);
  if (bag.cueArtist) fields.cueArtist = String(bag.cueArtist);
  if (bag.cueTrack != null && bag.cueTrack !== '') fields.cueTrack = bag.cueTrack;
  const start = Number(bag.cueStart);
  if (bag.cueStart != null && Number.isFinite(start) && start >= 0) fields.cueStart = start;
  const end = Number(bag.cueEnd);
  if (bag.cueEnd != null && Number.isFinite(end) && end >= 0) fields.cueEnd = end;
  return Object.keys(fields).length ? fields : null;
}

/** M3U text for a cue sheet whose FILE lines are already URLs. */
export function cueSheetToM3u(sheet) {
  const lines = ['#EXTM3U'];
  for (const track of sheet?.tracks || []) {
    const label = [track.performer, track.title].filter(Boolean).join(' - ') || track.file || 'Track';
    lines.push(`#EXTINF:-1,${String(label).replace(/[\r\n]/g, ' ')}`);
    lines.push(String(track.file || '').replace(/[\r\n]/g, ''));
  }
  return `${lines.join('\n')}\n`;
}

function normalizePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

function baseName(value) {
  const path = normalizePath(value);
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

function indexCueFiles(libraryItems, folders) {
  const byName = new Map();
  const roots = new Map(folders.map(folder => [folder.id, folder.path]));
  for (const entry of libraryItems || []) {
    if (typeof entry?.id !== 'string' || !entry.id || entry.ephemeral
        || entry.id.startsWith('dropped:') || (entry.kind && entry.kind !== 'audio')) continue;
    const relative = normalizePath(entry.rel);
    const root = roots.get(entry.folder);
    const path = normalizePath(entry.path || (root && relative ? root + '/' + relative : relative || entry.name));
    const name = baseName(path);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ path, relative, entry });
  }
  const matches = new Map();
  return (file) => {
    const path = normalizePath(file);
    if (!path || /^[a-z]+:\/\//i.test(path)) return null;
    if (matches.has(path)) return matches.get(path);
    let hit;
    let bestScore = Infinity;
    const hasDirectory = path.includes('/');
    for (const candidate of byName.get(baseName(path)) || []) {
      let score = 2;
      if (hasDirectory) {
        if (candidate.path === path || candidate.relative === path) score = 0;
        else if (candidate.path.endsWith(`/${path}`)) score = 1;
      }
      if (score < bestScore) {
        hit = candidate.entry;
        bestScore = score;
      } else if (score === bestScore && hit?.id !== candidate.entry.id) {
        hit = null;
      }
    }
    matches.set(path, hit);
    return hit;
  };
}

/**
 * Match each cue track to a library entry. Returns playlist item drafts
 * `{ ref, cueTitle?, cuePerformer?, cueTrack?, cueStart?, cueEnd? }` and the
 * display names of files that did not match.
 */
export function matchCueTracks(sheet, libraryItems, folders = []) {
  const items = [];
  const missing = [];
  const find = indexCueFiles(libraryItems, folders);
  for (const track of sheet?.tracks || []) {
    const hit = find(track.file);
    if (!hit) {
      missing.push((baseName(track.file) || track.file || 'unknown').slice(0, 160));
      continue;
    }
    const item = { ref: hit.id };
    if (track.title) item.cueTitle = track.title;
    const performer = track.performer || sheet?.performer || '';
    if (performer) item.cuePerformer = performer;
    if (track.number != null && track.number !== '') item.cueTrack = track.number;
    if (Number.isFinite(track.startSec)) item.cueStart = track.startSec;
    if (Number.isFinite(track.endSec)) item.cueEnd = track.endSec;
    items.push(item);
  }
  return { items, missing };
}
