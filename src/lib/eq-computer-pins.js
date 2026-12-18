import {
  audiobooksOf, bookAuthorName, bookGenreNames, bookTags, computerGroupKey, musicArtistName, musicGenreNames,
  computerBookTitle, computerAlbumKey, computerBookKey, computerItemId, computerShowKey, computerFileSubtitle,
  fileName, isAudiobook, isAudioSnippet, videoTitle,
} from './computer-catalog.js';
import { getComputerFolderName, onComputerFolderNamesChange } from './computer-folder-names.js';
import { computerLibrary, getComputerLibrary } from './computer-library.js';
import { computerPlaybackEntry } from './computer-play.js';
import {
  cloneEqCurve, getEffectiveEq, getEqPreset, loadComputerEqPins, loadEqState, saveComputerEqPins, saveEqState,
} from './eq-store.js';
import { isComputerFavoriteId } from './profile-storage.js';
import { emit, getState } from './state.js';

export const libraryFilters = ['Audiobooks', 'Videos', 'Music', 'Folders'];
const sections = { audiobooks: 'Audiobooks', videos: 'Videos', music: 'Music' };
const sectionOf = entry => entry.kind === 'video' ? 'videos' : isAudiobook(entry) ? 'audiobooks' : 'music';

export function normalizeEqFolder(path) {
  if (typeof path !== 'string') return '';
  const slashes = path.replaceAll('\\', '/');
  const prefix = slashes.startsWith('//') ? '//' : slashes.startsWith('/') ? '/' : '';
  const parts = slashes.split('/').filter(Boolean);
  const rootDepth = prefix === '//' ? 2 : /^[a-z]:$/i.test(parts[0]) ? 1 : 0;
  const normalized = parts.slice(0, rootDepth);
  for (const part of parts.slice(rootDepth)) {
    if (part === '..') {
      if (normalized.length > rootDepth) normalized.pop();
    } else if (part !== '.') normalized.push(part);
  }
  return (prefix + normalized.join('/')).toLowerCase();
}

function parent(path) {
  if (path.startsWith('//') && path.split('/').length <= 4) return '';
  if (path === '/') return '';
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index || 1) : '';
}

function directory(entry, roots) {
  if (!entry) return '';
  if (entry.path) return parent(normalizeEqFolder(entry.path));
  const base = roots ? roots.get(entry.folder) : getComputerLibrary().folders.find(f => f.id === entry.folder)?.path;
  const rel = entry.rel || '';
  if (/^(?:[a-z]:[\\/]|[\\/])/i.test(rel)) return parent(normalizeEqFolder(rel));
  if (!base) return '';
  if (!rel) return normalizeEqFolder(base);
  return parent(normalizeEqFolder(base.replace(/[\\/]+$/, '') + '/' + rel));
}

export function sectionTarget(section) {
  const type = sections[section];
  return { kind: 'section', id: 'computer:section:' + section, name: 'All ' + type, section, type };
}

export function folderTarget(folder) {
  const path = normalizeEqFolder(folder.path);
  return { kind: 'folder', id: 'computer:folder:' + path, path, name: folder.title || path, type: 'Folders' };
}

export function groupTarget(section, groupKind, group) {
  return {
    kind: 'group', groupKind, id: 'computer:group:' + section + ':' + groupKind + ':' + group.key,
    section, type: sections[section], name: group.title,
  };
}

export function containerTarget(section, group) {
  return {
    kind: 'container', id: 'computer:container:' + section + ':' + group.key,
    section, type: sections[section], name: group.title, entry: (group.tracks || group.entries)?.[0],
    ...(section === 'audiobooks' && group.genres && { book: { author: group.author, genres: group.genres } }),
  };
}

export function itemTarget(entry, name, section = sectionOf(entry)) {
  return {
    kind: 'item', id: computerItemId(entry), entry, section, type: sections[section],
    name: name || (section === 'videos' ? videoTitle(entry) : entry.title || fileName(entry)),
  };
}

function collection(entry, section) {
  if (section === 'videos') {
    if (entry.episode == null && entry.season == null) return null;
    return containerTarget(section, {
      key: entry.showKey || computerShowKey(entry), title: computerFileSubtitle(entry), entries: [entry],
    });
  }
  if (section === 'audiobooks') return containerTarget(section, {
    key: entry.bookKey || computerBookKey(entry), title: computerBookTitle(entry), entries: [entry],
  });
  return containerTarget(section, {
    key: computerAlbumKey(entry), title: entry.album?.trim() || 'Unknown album', tracks: [entry],
  });
}

// A chapter may only carry the generic Audiobook tag. Aggregate sibling tags
// once per immutable library snapshot without sorting books or their files.
const bookTagsBySnapshot = new WeakMap();
function catalogBookTags(items) {
  let tags = bookTagsBySnapshot.get(items);
  if (!tags) {
    tags = new Map();
    for (const entry of audiobooksOf(items)) {
      const key = computerBookKey(entry);
      if (!tags.has(key)) tags.set(key, []);
      tags.get(key).push(entry);
    }
    for (const [key, entries] of tags) tags.set(key, bookTags(entries));
    bookTagsBySnapshot.set(items, tags);
  }
  return tags;
}

function groupsFor({ section, entry, book }, items) {
  if (!entry || section === 'videos' || (!book && isAudioSnippet(entry))) return [];
  const group = (kind, title) => groupTarget(section, kind, { title, key: computerGroupKey(title) });
  const genre = title => group('genre', title);
  if (section === 'music') {
    return [group('artist', musicArtistName(entry)), ...Array.from(musicGenreNames(entry), genre)];
  }
  // Browse groups a whole book. Every part uses the same ordered tags
  // so a pinned genre stays effective when playback advances to another part.
  book ||= catalogBookTags(items).get(entry.bookKey || computerBookKey(entry)) || bookTags([entry]);
  return [group('author', bookAuthorName(book)), ...bookGenreNames(book).map(genre)];
}

export function resolveTargetPin(target, pins, eq) {
  function lookup(source) {
    const preset = getEqPreset(eq, pins[source.id]);
    if (!preset) return null;
    const label = source.kind === 'folder' ? 'folder ' + source.path : source.name;
    return { preset, source, label, direct: source.id === target.id };
  }
  const direct = lookup(target);
  if (direct || target.kind === 'section') return direct;
  if (target.kind === 'group') return lookup(sectionTarget(target.section));
  if (target.kind === 'item') {
    const group = collection(target.entry, target.section);
    const inherited = group && lookup(group);
    if (inherited) return inherited;
  }
  for (const group of groupsFor(target, getComputerLibrary().items)) {
    const inherited = lookup(group);
    if (inherited) return inherited;
  }
  // Walk complete components. A pin on Books must never match Books2.
  let path = target.kind === 'folder' ? parent(target.path) : directory(target.entry);
  while (path) {
    const inherited = lookup(folderTarget({ path }));
    if (inherited) return inherited;
    path = parent(path);
  }
  return target.section ? lookup(sectionTarget(target.section)) : null;
}

export function resolveComputerEqPin(item, pins = loadComputerEqPins(), eq = loadEqState()) {
  if (!isComputerFavoriteId(item?.id) || item.id.startsWith('computer:dropped:')) return null;
  const info = item._extra?.computer || {};
  const id = item.id.slice(9);
  const entry = computerLibrary.entryById(id) || computerPlaybackEntry(item);
  if (entry) return resolveTargetPin(itemTarget(entry, item.title), pins, eq);
  const fallback = {
    ...info, id, title: item.title, kind: item.type === 'video' ? 'video' : 'audio',
    ...(info.kind === 'Episode' && { episode: 0 }),
  };
  const section = info.kind === 'Audiobook' ? 'audiobooks' : sectionOf(fallback);
  return resolveTargetPin(itemTarget(fallback, item.title, section), pins, eq);
}

export function currentComputerPin(item, eq) {
  return isComputerFavoriteId(item?.id) ? resolveComputerEqPin(item, loadComputerEqPins(), eq) : null;
}

export function effectiveItemEq(eq, item, favorite, pin = currentComputerPin(item, eq)) {
  return pin ? cloneEqCurve({ ...pin.preset.curve, bypassed: eq.global.bypassed })
    : getEffectiveEq(eq, item?.id, favorite);
}

export function assignComputerPins(ids, presetId, { stationState, notify = true } = {}) {
  if (presetId && !getEqPreset(loadEqState(), presetId)) return false;
  try {
    // A mixed Library drop must roll back both stores on a failed write.
    if (stationState) saveEqState(stationState, undefined, error => { throw error; }, { ids, presetId });
    else saveComputerEqPins(ids, presetId);
  } catch {
    return false;
  }
  if (!notify) return true;
  emit('eq-change', { source: 'computer-pins', immediate: true });
  const item = getState().currentItem;
  if (isComputerFavoriteId(item?.id)) emit('eq-user-gesture', { item });
  return true;
}

// Snapshot arrays are replaced on catalog changes. Build one searchable row
// per group or folder and avoid sorting tracks, building trees or loading art.
let cache;
onComputerFolderNamesChange(() => { cache = null; });

export function computerEqIndex({ items, folders } = getComputerLibrary()) {
  if (cache?.items === items && cache.folders === folders) return cache.rows;
  const rows = new Map();
  const roots = new Map(folders.map(folder => [folder.id, folder.path]));
  function add(target, detail = '') {
    const search = computerGroupKey([target.name, target.type, detail].join(' '));
    rows.set(target.id, { ...target, detail, search });
  }
  for (const section of Object.keys(sections)) add(sectionTarget(section));
  function addFolder(path, key, name) {
    const target = folderTarget({ path });
    if (rows.has(target.id)) return false;
    target.name = getComputerFolderName(JSON.stringify(key)) || name || path.split('/').at(-1);
    add(target, target.path);
    return true;
  }
  for (const [id, path] of roots) {
    if (path) addFolder(normalizeEqFolder(path), [id], path.split(/[\\/]+/).filter(Boolean).at(-1));
  }
  for (const entry of items) {
    const section = sectionOf(entry);
    const path = directory(entry, roots);
    if (path && !rows.has('computer:folder:' + path)) {
      const parts = [entry.folder, ...(entry.rel || '').replaceAll('\\', '/').split('/').slice(0, -1)];
      let dir = path;
      while (dir && addFolder(dir, parts, parts.length > 1 ? parts.at(-1) : '')) {
        dir = parent(dir);
        parts.pop();
      }
    }
    const key = section === 'audiobooks' ? computerBookKey(entry)
      : section === 'music' ? computerAlbumKey(entry) :
        (entry.episode != null || entry.season != null) ? computerShowKey(entry) : '';
    const detail = [entry.album_artist || entry.artist, path].filter(Boolean).join(' - ');
    if (section === 'videos' && key) {
      add(itemTarget(entry), [entry.episode_title, entry.title, detail].filter(Boolean).join(' - '));
    }
    const known = key && rows.has('computer:container:' + section + ':' + key);
    const book = section === 'audiobooks' ? catalogBookTags(items).get(key) : undefined;
    // Index every song's groups and each book's Browse groups once, even if
    // a short audio snippet created the book's container row first.
    if ((book && !known) || (section === 'music' && !isAudioSnippet(entry))) {
      for (const group of groupsFor({ section, entry, book }, items)) {
        if (!rows.has(group.id)) add(group, { author: 'Author', artist: 'Artist', genre: 'Genre' }[group.groupKind]);
      }
    }
    if (known) continue;
    const target = collection(entry, section) || itemTarget(entry);
    if (book) target.book = book;
    if (!rows.has(target.id)) add(target, detail);
  }
  cache = { items, folders, rows };
  return rows;
}
