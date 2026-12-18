// Keep the File and its playback URL out of playlist rows and player metadata.
// Match worldmedia_computer_library.py, plus standalone ALAC files.
const audio = new Set('mp3 m4a m4b aac flac wav aiff aif alac ape wv dsf dff wma opus ogg oga mka ac3 dts mp2 mpc tta'.split(' '));
const video = new Set('mp4 m4v mkv webm avi wmv mov mpg mpeg ts m2ts mts vob flv ogv 3gp divx asf'.split(' '));
const dropped = new Map();
const ids = new WeakMap();
let sequence = 0;

function extension(file) {
  return /\.([a-z0-9]+)$/i.exec(file?.name || '')?.[1].toLowerCase();
}

export function mediaFiles(files) {
  return Array.from(files || []).filter(file => {
    const ext = extension(file);
    return audio.has(ext) || video.has(ext);
  });
}

function pathKey(path) {
  const normalized = path.replaceAll('\\', '/').replace(/\/+/g, '/');
  return /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path) ? normalized.toLowerCase() : normalized;
}

export function indexedDropRefs(files, library = {}) {
  const paths = new Map();
  if (files.some(file => file.pywebviewFullPath || file.path)) {
    const roots = new Map((library.folders || []).map(folder => [folder.id, folder]));
    for (const entry of library.items || []) {
      const folder = roots.get(entry.folder);
      if (entry.error || folder?.available === false || library.missingFiles?.has(entry.id)) continue;
      const root = folder?.path;
      const path = entry.path || (root && entry.rel && root + '/' + entry.rel);
      if (path) paths.set(pathKey(path), entry.id);
    }
  }
  return files.map(file => paths.get(pathKey(file.pywebviewFullPath || file.path || '')));
}

export function droppedPlaylistItems(files, library) {
  const refs = indexedDropRefs(files, library);
  const items = [];
  for (const [index, file] of files.entries()) {
    const ref = refs[index];
    if (ref) {
      items.push({ ref });
      continue;
    }
    const existing = ids.get(file);
    if (dropped.has(existing)) {
      items.push({ ref: existing });
      continue;
    }
    const ext = extension(file);
    if (!audio.has(ext) && !video.has(ext)) continue;
    const id = 'dropped:' + ++sequence;
    const name = file.name.split(/[\\/]/).pop();
    const entry = {
      id, ephemeral: true, ext, size: file.size, kind: video.has(ext) ? 'video' : 'audio',
      title: name.slice(0, -ext.length - 1) || name,
    };
    dropped.set(id, { entry, file, listed: true, users: 0 });
    ids.set(file, id);
    items.push({ ref: id });
  }
  return items;
}

export function droppedEntry(id) {
  const record = dropped.get(id);
  return record?.listed ? record.entry : undefined;
}

function releaseRecord(id, record) {
  if (record.listed || record.users) return;
  if (record.url) URL.revokeObjectURL(record.url);
  dropped.delete(id);
}

export function openDroppedMedia(id) {
  const record = dropped.get(id);
  if (!record) {
    throw Object.assign(new Error('Dropped file no longer available.'), { code: 'COMPUTER_DROP_GONE' });
  }
  record.url ||= URL.createObjectURL(record.file);
  record.users++;
  let released = false;
  return {
    kind: record.entry.kind, url: record.url, ephemeral: true,
    release() {
      if (released) return;
      released = true;
      record.users--;
      releaseRecord(id, record);
    },
  };
}

// Rows can be copied to other playlists. Release only after a successful
// commit, when the last row referencing this file has gone away.
export function releaseUnusedDrops(lists) {
  if (!dropped.size) return;
  const unused = new Set(dropped.keys());
  for (const list of lists) {
    for (const item of list.items) unused.delete(item.ref);
    if (!unused.size) break;
  }
  for (const [id, record] of dropped) {
    record.listed = !unused.has(id);
    releaseRecord(id, record);
  }
}

export function skippedDropMessage(count) {
  return count ? 'Skipped ' + count + (count === 1 ? ' unsupported file.' : ' unsupported files.') : '';
}
