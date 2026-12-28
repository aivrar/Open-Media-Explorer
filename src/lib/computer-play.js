import { normalizeChapters } from '../modes/computer-chapters.js';
import {
  audioLayout, bitrateText, computerAlbumKey, computerBookKey, computerFileFormat, computerFileKind,
  computerFolderKeys, computerItemId, computerShowKey, episodeTitle, fileName, formatDetails, isAudiobook, movieCodec,
  movieResolution, musicOf, videoTitle, videosOf,
} from './computer-catalog.js';
import { droppedEntry } from './computer-dropped-files.js';
import { computerLibrary } from './computer-library.js';
import { loudnessFields } from './computer-levelling.js';
import { cueTimingFields } from './cue-sheet.js';
import { makeItem } from './item-model.js';
import { applyComputerMoves, findBookResumeByFileIds, partResumeGeneration, readPartResume, rememberPartResume } from './part-resume.js';
import { playerActions } from './player-actions.js';
import { emit, getState } from './state.js';

export const COMPUTER_OFFLINE_TOOLTIP = 'The folder is not connected.';
export const COMPUTER_MISSING_TOOLTIP = 'The file is no longer there.';
const OFFLINE_MESSAGE = 'That folder is not connected.';
// The play route also returns ENTRY_NOT_FOUND when the folder is no longer approved.
const folderRefusals = new Set(['COMPUTER_FOLDER_OFFLINE', 'COMPUTER_ENTRY_NOT_FOUND']);

export function isComputerFolderRefusal(error) {
  return folderRefusals.has(error?.code);
}

export function reportOfflineComputerFolder() {
  return playerActions?.showComputerSelectionMessage(OFFLINE_MESSAGE) ?? false;
}

const FILE_PART = 'file';
const RESUME_SAVE_MS = 15_000;
const SKIP_DELAY_MS = 2_000;
const FAILURE_LIMIT = 3;
let queue = null;
let skipTimer = null;
let shuffleMode = false;
let pendingScope = null;
let pendingSelectionRefusal;
const shuffleListeners = new Set();

const SHUFFLE_SCOPE_SHORT_LABELS = Object.freeze({
  all: 'All',
  folder: 'Folder',
  album: 'Album',
  artist: 'Artist',
  favorites: 'Favorites',
  playlist: 'Playlist',
  videos: 'All',
  genre: 'Genre',
  search: 'Search',
  show: 'Show',
});

const SHUFFLE_SCOPE_DEFAULT_LABELS = Object.freeze({
  all: 'All songs',
  folder: 'Folder',
  album: 'Album',
  artist: 'Artist',
  favorites: 'Favorites',
  playlist: 'Playlist',
  videos: 'All videos',
  genre: 'Genre',
  search: 'Search',
  show: 'Show',
});

function normalizeShuffleScope(scope) {
  if (!scope || typeof scope !== 'object') return null;
  const kind = String(scope.kind || '').trim().toLowerCase();
  const label = String(scope.label || '').trim() || SHUFFLE_SCOPE_DEFAULT_LABELS[kind] || '';
  const key = String(scope.key || '').trim() || kind;
  if (!kind && !label) return null;
  return { kind, key, label };
}

function sameShuffleScope(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.key === b.key && a.label === b.label;
}

function notifyShuffleListeners() {
  for (const fn of [...shuffleListeners]) {
    try { fn(isComputerShuffle()); } catch (_) {}
  }
}

export function describeComputerShuffleScope(selection = queue) {
  const scope = normalizeShuffleScope(selection?.scope);
  if (!scope) return { kind: '', key: '', label: '', shortLabel: '' };
  return { ...scope, shortLabel: SHUFFLE_SCOPE_SHORT_LABELS[scope.kind] || '' };
}

export function isComputerShuffleScopeActive(scope) {
  if (!isComputerShuffle()) return false;
  const target = normalizeShuffleScope(scope);
  const current = normalizeShuffleScope(queue?.scope);
  if (!target || !current) return false;
  return current.key === target.key;
}

// Capture these only during the synchronous handoff to playComputerEntries.
// Wrappers can forward their usual options without retaining a view on the queue.
export function runWithComputerScope(scope, fn, onSelectionRefusal) {
  const previous = pendingScope;
  const previousRefusal = pendingSelectionRefusal;
  pendingScope = normalizeShuffleScope(scope);
  pendingSelectionRefusal = onSelectionRefusal;
  try {
    return fn();
  } finally {
    pendingScope = previous;
    pendingSelectionRefusal = previousRefusal;
  }
}

export function isComputerShuffle() {
  const current = queue?.entries[queue.index];
  // Audiobooks keep their order and leave the music preference available.
  return current && queue.bookKey == null && !isAudiobook(current) ? queue.shuffled ?? shuffleMode : shuffleMode;
}

export function onComputerShuffleChange(fn) {
  shuffleListeners.add(fn);
  return () => shuffleListeners.delete(fn);
}

function shuffleOrder(entries, keepIndex, random = Math.random) {
  const order = [...entries];
  const [chosen] = order.splice(keepIndex, 1);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.unshift(chosen);
  return order;
}

function playableLibraryEntries(library, kind) {
  const offline = new Set((library.folders || []).filter(folder => folder.available === false).map(folder => folder.id));
  const entries = kind === 'audio' ? musicOf(library.items) : videosOf(library.items);
  return entries.filter(entry => !entry.error && !entry.missing && !entry.offline
    && !offline.has(entry.folder) && !library.missingFiles?.has(entry.id));
}

// A queue started with Shuffle all has no saved origin. Offer the current
// album or folder on the following cycle only if it narrows the selection.
function localShuffleTarget(current, entries) {
  if (current.kind === 'audio' && current.album) {
    const key = computerAlbumKey(current);
    const album = entries.filter(entry => computerAlbumKey(entry) === key);
    if (album.length && album.length < entries.length) {
      return { entries: album, scope: { kind: 'album', key: 'album:' + key, label: 'Album: ' + current.album } };
    }
  }
  if (current.folder) {
    const key = computerFolderKeys(current).at(-1);
    const folder = entries.filter(entry => computerFolderKeys(entry).at(-1) === key);
    if (folder.length && folder.length < entries.length) {
      const name = current.rel?.split('/').at(-2);
      return { entries: folder, scope: { kind: 'folder', key: 'folder:' + key, label: name ? 'Folder: ' + name : 'Folder' } };
    }
  }
  return null;
}

// The bar also syncs on playback ticks. Only scan the library once per
// selection and library snapshot, sharing the result with the click handler.
let shufflePlan = null;
function shuffleTarget() {
  const current = queue?.entries[queue.index];
  const kind = queue?.scope?.kind;
  if (!kind || !['audio', 'video'].includes(current?.kind) || queue.bookKey != null || queue.tunerOrigin
      || isAudiobook(current)) return null;
  const all = kind === 'all' || kind === 'videos';
  // A scoped queue turns on in place. An active All queue always turns off.
  const shuffled = isComputerShuffle();
  if (all ? shuffled : !shuffled) return null;
  const library = computerLibrary.getComputerLibrary();
  if (shufflePlan && shufflePlan.items === library.items && shufflePlan.folders === library.folders
      && shufflePlan.missingFiles === library.missingFiles && shufflePlan.current === current) {
    return shufflePlan.target;
  }
  const entries = playableLibraryEntries(library, current.kind);
  let target = null;
  if (all) {
    if (entries.some(entry => entry.id === current.id)) target = localShuffleTarget(current, entries);
  } else if (entries.length) {
    target = { entries, scope: normalizeShuffleScope({ kind: current.kind === 'audio' ? 'all' : 'videos' }) };
  }
  shufflePlan = { items: library.items, folders: library.folders, missingFiles: library.missingFiles, current, target };
  return target;
}

export function computerShuffleTitle() {
  const scope = describeComputerShuffleScope();
  const target = shuffleTarget();
  if (!isComputerShuffle()) return 'Shuffle: Off (click to shuffle ' + (target?.scope.label || scope.label || 'queue') + ')';
  const action = target ? 'shuffle all' : 'turn off';
  return 'Shuffle: ' + (scope.label || 'On') + ' (click to ' + action + ')';
}

function orderedQueue(entries, current, matchCue = true) {
  let index = entries.findIndex(entry => entry === current
    || (current.playlistKey && entry.playlistKey === current.playlistKey));
  if (index < 0) index = entries.findIndex(entry => entry.id === current.id && (!matchCue || entry.cueStart === current.cueStart));
  // A song reached via All may be outside the origin. Let it finish, then
  // continue at the start of the saved list, without adding it to the scope.
  return index < 0
    ? { entries: [current, ...entries], index: 0, outsideScope: true }
    : { entries: [...entries], index, outsideScope: false };
}

export function cycleComputerShuffle({ random = Math.random } = {}) {
  const target = shuffleTarget();
  const shuffled = isComputerShuffle();
  if (!target) return setComputerShuffle(!shuffled, { random });

  const current = queue.entries[queue.index];
  if (shuffled) {
    queue.shuffleOrigin = { scope: queue.scope, entries: queue.originalEntries || queue.entries };
  }
  // Keep the playing CUE slice, even when the library's entry is the whole file.
  const ordered = orderedQueue(target.entries, current, false);
  ordered.entries[ordered.index] = current;
  queue.scope = target.scope;
  queue.originalEntries = target.entries;
  queue.outsideScope = ordered.outsideScope;
  queue.entries = shuffleOrder(ordered.entries, ordered.index, random);
  queue.index = 0;
  queue.shuffled = true;
  shuffleMode = true;
  shufflePlan = null;
  notifyShuffleListeners();
  emit('computer-queue-change', queue);
  return true;
}

export function setComputerShuffle(enabled, { random = Math.random } = {}) {
  const next = Boolean(enabled);
  const wasOn = isComputerShuffle();
  shuffleMode = next;
  let queueUpdated = false;
  if (queue?.entries.length && queue.bookKey == null) {
    if (next && !queue.shuffled && !queue.entries.some(isAudiobook)) {
      queue.originalEntries ||= [...queue.entries];
      queue.entries = shuffleOrder(queue.entries, queue.index, random);
      queue.index = 0;
      queue.shuffled = true;
      queueUpdated = true;
    } else if (!next && queue.shuffled) {
      const current = queue.entries[queue.index];
      if (queue.shuffleOrigin) {
        queue.scope = queue.shuffleOrigin.scope;
        queue.originalEntries = queue.shuffleOrigin.entries;
        delete queue.shuffleOrigin;
      }
      if (queue.originalEntries?.length) Object.assign(queue, orderedQueue(queue.originalEntries, current));
      queue.shuffled = false;
      queueUpdated = true;
    }
  }
  if (queueUpdated) shufflePlan = null;
  if (wasOn !== isComputerShuffle()) notifyShuffleListeners();
  if (queueUpdated) emit('computer-queue-change', queue);
  return shuffleMode;
}

function computerVideoFormat(entry) {
  const resolution = entry.height === 480 ? '480p' : movieResolution(entry);
  const video = entry.vcodec === 'mpeg2video' ? 'MPEG-2' : movieCodec(entry.vcodec);
  const audio = movieCodec(entry.acodec);
  const layout = entry.channels > 2 ? audioLayout(entry.channels) : '';
  const audioFormat = [audio, layout].filter(Boolean).join(entry.acodec === 'ac3' ? ' ' : ' \u00b7 ');
  return [resolution, video, audioFormat].filter(Boolean).join(' \u00b7 ');
}

// Keep catalog metadata available for playback without serializing it into favorites.
const playbackEntries = new WeakMap();
export const computerPlaybackEntry = item => playbackEntries.get(item?._extra?.computer);

export function makeComputerItem(entry, { videoTitleSource } = {}) {
  const type = entry.kind === 'video' ? 'video' : 'audio';
  const titleSource = type === 'video'
    ? videoTitleSource ?? (getState()?.settings?.computerVideoTitles || 'metadata') : 'metadata';
  const { id, artist = '', album = '', duration = null } = entry;
  const chapters = normalizeChapters(entry.chapters);
  const kind = computerFileKind(entry);
  const format = (type === 'video' && computerVideoFormat(entry)) || computerFileFormat(entry);
  const item = makeItem({
    id: computerItemId(entry), source: 'computer', type, stream_kind: type,
    delivery: 'on-demand', title: type === 'video' ? videoTitle(entry, { titleSource }) : entry.title || fileName(entry), year: entry.year,
    description: type === 'video' ? '' : [artist, album].filter(Boolean).join(' \u00B7 '),
    _extra: { computer: {
      id, artist, album, duration, format,
      ...(entry.ephemeral && { ephemeral: true }),
      ...(type === 'audio' && entry.album_artist && { album_artist: entry.album_artist }),
      ...(type === 'audio' && entry.genre && { genre: entry.genre }),
      ...(kind === 'Audiobook' && entry.theme && { theme: entry.theme }),
      ...(entry.folder && { folder: entry.folder }),
      ...(entry.rel && { rel: entry.rel }),
      ...loudnessFields(entry),
      ...(entry.duration_estimated === true && { duration_estimated: true }),
      ...(type === 'video' && Number.isSafeInteger(entry.width) && entry.width > 0
        && Number.isSafeInteger(entry.height) && entry.height > 0
        && { width: entry.width, height: entry.height }),
      ...(type === 'video' && Number.isFinite(entry.display_aspect) && entry.display_aspect > 0
        && { display_aspect: entry.display_aspect }),
      ...(type === 'video' && Number.isSafeInteger(entry.rotation) && entry.rotation % 90 === 0
        && { rotation: ((entry.rotation % 360) + 360) % 360 }),
      ...(type === 'video' && Number.isFinite(entry.size) && Number.isFinite(entry.mtime)
        && { size: entry.size, mtime: entry.mtime }),
      ...(entry.ext && { ext: entry.ext }), ...(entry.error && { unreadable: true }),
      formatDetails: type === 'video' ? format : formatDetails(entry, { includeBitrate: false }),
      ...(type === 'audio' && entry.bitrate && { bitrate: bitrateText(entry) }),
      ...(entry.art_ver && { artVer: entry.art_ver }),
      ...((entry.art || entry.has_cover) && { hasCover: true }), ...(kind && { kind }),
      ...(type === 'video' && !entry.art && entry.has_cover === false && { noPicture: true }),
      ...(entry.folder && entry.art?.file && !entry.has_cover
        && { coverKey: JSON.stringify([entry.folder, entry.art.file]) }),
      ...(kind === 'Audiobook' && { bookKey: computerBookKey(entry) }),
      ...(kind === 'Episode' && {
        episodeTitle: episodeTitle(entry, { titleSource }), showKey: computerShowKey(entry),
      }),
      ...(chapters.length ? { chapters } : {}),
      ...(cueTimingFields(entry) || {}),
    } },
  });
  playbackEntries.set(item._extra.computer, entry);
  return item;
}

export function computerSubtitle(item) {
  if (item.type !== 'video') return item.description;
  const computer = item._extra?.computer;
  return computer?.kind === 'Episode' ? computer.episodeTitle || '' : 'Video';
}

const CONVERSION_AUDIO_CODECS = Object.freeze({
  aac: 'AAC',
  ac3: 'AC-3',
  'ac-3': 'AC-3',
  alac: 'ALAC',
  amr: 'AMR',
  amrnb: 'AMR',
  amrwb: 'AMR',
  ape: 'APE',
  dca: 'DTS',
  dsd: 'DSD',
  dst: 'DSD',
  dts: 'DTS',
  eac3: 'E-AC-3',
  'e-ac-3': 'E-AC-3',
  flac: 'FLAC',
  mlp: 'MLP',
  mp1: 'MP1',
  mp2: 'MP2',
  mp3: 'MP3',
  opus: 'Opus',
  pcm: 'PCM',
  shorten: 'SHN',
  shn: 'SHN',
  tak: 'TAK',
  truehd: 'TrueHD',
  vorbis: 'Vorbis',
  wavpack: 'WavPack',
  wv: 'WavPack',
});

const CONVERSION_VIDEO_CODECS = Object.freeze({
  av1: 'AV1',
  av01: 'AV1',
  avc: 'H.264',
  avc1: 'H.264',
  divx: 'MPEG-4',
  flv1: 'FLV',
  h264: 'H.264',
  'h.264': 'H.264',
  h265: 'HEVC',
  hevc: 'HEVC',
  hev1: 'HEVC',
  hvc1: 'HEVC',
  mjpeg: 'MJPEG',
  mpeg1: 'MPEG-1',
  'mpeg-1': 'MPEG-1',
  mpeg1video: 'MPEG-1',
  mpeg2: 'MPEG-2',
  'mpeg-2': 'MPEG-2',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4',
  'mpeg-4': 'MPEG-4',
  prores: 'ProRes',
  theora: 'Theora',
  vc1: 'VC-1',
  'vc-1': 'VC-1',
  vp8: 'VP8',
  vp9: 'VP9',
  wvc1: 'VC-1',
  xvid: 'MPEG-4',
});

const CONVERSION_CONTAINERS = Object.freeze({
  '3g2': '3GP',
  '3gp': '3GP',
  '3gpp': '3GP',
  aif: 'AIFF',
  aiff: 'AIFF',
  asf: 'WMV',
  avi: 'AVI',
  dff: 'DSD',
  dsf: 'DSD',
  flac: 'FLAC',
  flv: 'FLV',
  m2ts: 'TS',
  m4a: 'M4A',
  m4b: 'M4B',
  m4v: 'MP4',
  matroska: 'MKV',
  mka: 'MKV',
  mkv: 'MKV',
  mov: 'MOV',
  mp4: 'MP4',
  mpeg: 'MPEG',
  mpegts: 'TS',
  mpg: 'MPEG',
  mts: 'TS',
  oga: 'OGG',
  ogg: 'OGG',
  ogv: 'OGG',
  rm: 'RM',
  rmvb: 'RM',
  ts: 'TS',
  vob: 'VOB',
  wav: 'WAV',
  webm: 'WebM',
  wma: 'WMA',
  wmv: 'WMV',
});

const NATIVE_VIDEO_CODECS = new Set(['h264', 'h.264', 'avc', 'avc1', 'vp8', 'vp9', 'av1', 'av01']);
const NATIVE_VIDEO_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);

function cleanCodecKey(raw) {
  return String(raw || '').trim().toLowerCase();
}

function labelAudioCodec(raw) {
  const key = cleanCodecKey(raw);
  if (!key) return '';
  if (Object.hasOwn(CONVERSION_AUDIO_CODECS, key)) return CONVERSION_AUDIO_CODECS[key];
  if (key.startsWith('pcm_')) return 'PCM';
  if (key.startsWith('wma')) return 'WMA';
  if (key.startsWith('dsd_')) return 'DSD';
  if (/^dsd\d+$/.test(key)) return key.toUpperCase();
  if (key.startsWith('amr')) return 'AMR';
  if (key.startsWith('mpc') || key.startsWith('musepack')) return 'MPC';
  return key.toUpperCase();
}

function labelVideoCodec(raw) {
  const key = cleanCodecKey(raw);
  if (!key) return '';
  if (Object.hasOwn(CONVERSION_VIDEO_CODECS, key)) return CONVERSION_VIDEO_CODECS[key];
  if (key.startsWith('wmv')) return 'WMV';
  if (key.startsWith('msmpeg4')) return 'MPEG-4';
  return key.toUpperCase();
}

function labelContainer(container, ext) {
  const cleanExt = cleanCodecKey(ext).replace(/^\./, '');
  if (cleanExt) {
    return Object.hasOwn(CONVERSION_CONTAINERS, cleanExt)
      ? CONVERSION_CONTAINERS[cleanExt]
      : cleanExt.toUpperCase();
  }
  const first = String(container || '').split(',')[0].trim().toLowerCase().replace(/^\./, '');
  if (!first) return '';
  return Object.hasOwn(CONVERSION_CONTAINERS, first)
    ? CONVERSION_CONTAINERS[first]
    : first.toUpperCase();
}

function inferCodecsFromFormat(formatText, type) {
  const text = String(formatText || '').trim();
  if (!text) return { acodec: '', vcodec: '' };
  if (type === 'audio') {
    const first = text.split(/\s+|\u00b7/)[0].trim().toLowerCase();
    if (!first) return { acodec: '', vcodec: '' };
    if (Object.hasOwn(CONVERSION_AUDIO_CODECS, first)
      || first.startsWith('wma') || first.startsWith('pcm') || /^dsd\d*$/.test(first)) {
      return { acodec: first, vcodec: '' };
    }
    return { acodec: '', vcodec: '' };
  }
  let vcodec = '';
  let acodec = '';
  for (const part of text.split('\u00b7')) {
    const head = part.trim().split(/\s+/)[0]?.toLowerCase() || '';
    if (!head) continue;
    if (!vcodec && (Object.hasOwn(CONVERSION_VIDEO_CODECS, head) || head.startsWith('wmv'))) {
      vcodec = head;
    } else if (!acodec && (Object.hasOwn(CONVERSION_AUDIO_CODECS, head) || head.startsWith('wma') || head.startsWith('pcm'))) {
      acodec = head;
    }
  }
  return { acodec, vcodec };
}

/**
 * Describe an active FFmpeg conversion for a local Computer item as a concise
 * source -> target badge pair (e.g. DTS -> AAC, HEVC -> H.264, ALAC -> FLAC).
 */
export function describeComputerConversion(item, { activeAudioTrack = null, entry = null } = {}) {
  const extra = item?._extra || {};
  const computer = extra.computer || {};
  const type = item?.type || (entry?.kind === 'video' ? 'video' : entry?.kind === 'audio' ? 'audio' : '');
  const inferred = inferCodecsFromFormat(computer.format || computer.formatDetails, type);

  const trackCodec = activeAudioTrack?.codec || activeAudioTrack?.acodec || '';
  const entryTrack = entry?.audio_tracks?.find?.((track) => track?.selected)
    || entry?.audio_tracks?.find?.((track) => track?.default)
    || null;
  const rawAudio = trackCodec
    || extra.acodec || computer.acodec || entry?.acodec
    || entryTrack?.codec || entryTrack?.acodec
    || inferred.acodec || '';
  const rawVideo = extra.vcodec || computer.vcodec || entry?.vcodec || inferred.vcodec || '';
  const rawContainer = extra.container || computer.container || entry?.container || '';
  const rawExt = extra.ext || computer.ext || entry?.ext || '';
  const pixFmt = cleanCodecKey(extra.pix_fmt || computer.pixFmt || computer.pix_fmt || entry?.pix_fmt || '');

  const audioKey = cleanCodecKey(rawAudio);
  const videoKey = cleanCodecKey(rawVideo);
  const audioLabel = labelAudioCodec(rawAudio);
  const videoLabel = labelVideoCodec(rawVideo);
  const containerLabel = labelContainer(rawContainer, rawExt);

  let from = 'SOURCE';
  let to = 'WEB';

  if (type === 'audio') {
    to = 'FLAC';
    if (audioLabel && audioLabel !== 'FLAC') {
      from = audioLabel;
    } else if (containerLabel && containerLabel !== 'FLAC') {
      from = containerLabel;
    } else if (audioLabel) {
      from = audioLabel;
    }
  } else if (type === 'video') {
    const isH264 = videoKey === 'h264' || videoKey === 'h.264' || videoKey === 'avc' || videoKey === 'avc1';
    const isTenBitH264 = isH264 && Boolean(pixFmt) && pixFmt !== 'yuv420p';
    const videoNeedsTranscode = Boolean(videoKey) && (!NATIVE_VIDEO_CODECS.has(videoKey) || isTenBitH264);
    const audioNeedsTranscode = Boolean(audioKey) && !NATIVE_VIDEO_AUDIO_CODECS.has(audioKey);

    if (audioNeedsTranscode && videoNeedsTranscode) {
      from = `${isTenBitH264 ? 'H.264 10-bit' : videoLabel}/${audioLabel}`;
      to = 'H.264/AAC';
    } else if (audioNeedsTranscode) {
      from = audioLabel;
      to = 'AAC';
    } else if (videoNeedsTranscode) {
      from = isTenBitH264 ? 'H.264 10-bit' : videoLabel;
      to = 'H.264';
    } else if (containerLabel) {
      from = containerLabel;
      to = 'H.264/AAC';
    }
  } else if (audioLabel) {
    from = audioLabel;
    to = 'AAC';
  } else if (videoLabel) {
    from = videoLabel;
    to = 'H.264';
  } else if (containerLabel) {
    from = containerLabel;
    to = 'WEB';
  }

  return {
    from,
    to,
    label: `${from} \u203a\u203a\u203a ${to}`,
    ariaLabel: `Live decoding: ${from} to ${to} (original file untouched)`,
    title: `Live FFmpeg decoding: ${from} to ${to} (original file untouched)`,
  };
}

const computerPlayMessages = new Set([
  'Install FFmpeg in Settings to play this format.',
  'This file could not be converted.',
  'There is not enough disk space to prepare this file.',
  'This file takes too long to prepare.',
  'This file cannot be read.',
  'That file is not in the library.',
  'Playback is unavailable during shutdown.',
  'This format cannot be played yet.',
]);

const computerRefusalMessages = new Map([
  ['COMPUTER_FILE_GONE', 'That file is no longer there.'],
  ['COMPUTER_FOLDER_OFFLINE', OFFLINE_MESSAGE],
  ['COMPUTER_ENTRY_NOT_FOUND', 'That file is not in the library.'],
  ['COMPUTER_VIDEO_TOO_SHORT', 'This file is too short to play.'],
  ['COMPUTER_FILE_UNREADABLE', 'This file cannot be read.'],
  ['COMPUTER_PLAY_PROPERTIES_UNAVAILABLE', 'This file cannot be read.'],
  ['COMPUTER_CONVERT_FAILED', 'This file could not be converted.'],
  ['COMPUTER_CONVERT_PROCESS_TIMEOUT', 'This file could not be converted.'],
  ['COMPUTER_CONVERT_FFMPEG', 'Install FFmpeg in Settings to play this format.'],
  ['COMPUTER_CONVERT_DISK', 'There is not enough disk space to prepare this file.'],
]);

export function reportMissingComputerFile() {
  return playerActions?.showComputerSelectionMessage(computerOpenMessage({ code: 'COMPUTER_FILE_GONE' })) ?? false;
}

export function computerOpenMessage(error, selectionTitle) {
  if (error?.retryable && error.message && error.message !== 'Local control request failed.') return error.message;
  if (computerPlayMessages.has(error?.message)) return error.message;
  if (error?.code === 'COMPUTER_DROP_GONE') return 'Dropped file no longer available.';
  if (error?.code === 'COMPUTER_MEDIA_EXPIRED') return 'This play link has expired.';
  const refusal = computerRefusalMessages.get(error?.code);
  if (refusal) return refusal;
  if (selectionTitle) {
    if (error?.status && error.message && error.message !== 'Local control request failed.') return error.message;
    return 'Could not open ' + selectionTitle + '.';
  }
  return 'This file could not be opened.';
}

export function computerHlsConfig(HlsLib, startPosition) {
  const errorRetry = {
    maxNumRetry: 5, // Six requests including the first.
    retryDelayMs: 400,
    maxRetryDelayMs: 400,
    shouldRetry: (_config, _count, _timeout, response, retry) => retry && response?.code === 503,
  };
  const loadPolicy = (timeout, retry) => ({
    default: { maxTimeToFirstByteMs: timeout, maxLoadTimeMs: timeout, timeoutRetry: null, errorRetry: retry },
  });
  // The stream controller skips its retry delay while the element is seeking.
  // Give fragment retries to the vendored XHR loader so they wait even then.
  class ComputerFragmentLoader extends HlsLib.DefaultConfig.loader {
    load(context, config, callbacks) {
      return super.load(context, { ...config, loadPolicy: { ...config.loadPolicy, errorRetry } }, callbacks);
    }
  }
  return {
    startPosition,
    maxBufferLength: 30,
    maxMaxBufferLength: 60,
    backBufferLength: 30,
    lowLatencyMode: false,
    maxFragLookUpTolerance: 0, // The server playlist has an exact six-second grid.
    // Computer subtitles are delivered externally via <track> in computer-tracks.js.
    renderTextTracksNatively: false,
    enableWebVTT: false,
    enableCEA708Captions: false,
    enableIMSC1: false,
    manifestLoadPolicy: loadPolicy(20_000, errorRetry),
    playlistLoadPolicy: loadPolicy(20_000, errorRetry),
    // The server can spend 15 seconds on its first encoder, then 30 on its fallback.
    fragLoadPolicy: loadPolicy(50_000, null),
    fLoader: ComputerFragmentLoader,
  };
}

export function computerHlsErrorMessage(data, fallback) {
  // The default hls.js XHR loader keeps the server response on networkDetails.
  const body = data.networkDetails?.response;
  try {
    const text = body instanceof ArrayBuffer ? new TextDecoder().decode(body) : body;
    const error = JSON.parse(text)?.error;
    return error?.message || fallback || computerOpenMessage(error);
  } catch {
    return fallback || computerOpenMessage();
  }
}

export function isComputerFormatError(mediaError, playError) {
  return mediaError?.code === 3 || mediaError?.code === 4
    || (!mediaError?.code && playError?.name === 'NotSupportedError');
}

export function cancelComputerAdvance() {
  clearTimeout(skipTimer);
  skipTimer = null;
}

export function setComputerQueue(next) {
  cancelComputerAdvance();
  const wasOn = isComputerShuffle();
  const prevScope = queue?.scope ?? null;
  const prevShuffled = Boolean(queue?.shuffled);
  if (next) {
    const advance = next.advanceFrom;
    delete next.advanceFrom;
    if (advance && queue === advance.queue && queue.entries !== advance.entries) {
      // A pending open may complete after the user changes Shuffle. Keep the
      // completed selection and use the latest queue order for its neighbors.
      const selected = next.entries[next.index];
      const entries = queue.outsideScope ? queue.entries.slice(1) : queue.entries;
      delete next.shuffleOrigin;
      Object.assign(next, queue, orderedQueue(entries, selected));
    }
    next.scope = normalizeShuffleScope(next.scope);
    // Drop a temporary outside song once playback reaches the restored scope.
    if (next.outsideScope && next.index > 0) {
      next.outsideScope = false;
      next.entries = next.entries.slice(1);
      next.index--;
    }
  }
  queue = next;
  shufflePlan = null;
  const nextScope = queue?.scope ?? null;
  const current = queue?.entries[queue.index];
  if (nextScope && current && typeof queue.shuffled === 'boolean' && queue.bookKey == null
      && !queue.tunerOrigin && !isAudiobook(current)) shuffleMode = queue.shuffled;
  if (wasOn !== isComputerShuffle() || (!sameShuffleScope(prevScope, nextScope) && (isComputerShuffle() || prevShuffled))) {
    notifyShuffleListeners();
  }
}

export function clearComputerQueue() {
  setComputerQueue(null);
}

export function computerQueueState() {
  return queue;
}

export function reconcileComputerQueueEntries(entriesById) {
  if (!queue || !entriesById?.size) return false;
  let changed = false;
  for (const list of [queue.entries, queue.originalEntries, queue.shuffleOrigin?.entries]) {
    if (!list) continue;
    for (const [index, entry] of list.entries()) {
      const latest = entry?.id ? entriesById.get(entry.id) : null;
      if (latest && latest !== entry) {
        if (list === queue.entries && index === queue.index && queue.bookKey != null
            && computerBookKey(entry) !== computerBookKey(latest)) {
          queue.bookKey = computerBookKey(latest);
          if (list.length > 1) queue.regrouped = true;
        }
        const cue = cueTimingFields(entry);
        list[index] = cue || entry.playlistKey
          ? { ...latest, ...(cue || {}), ...(entry.playlistKey ? { playlistKey: entry.playlistKey } : {}) }
          : latest;
        changed = true;
      }
    }
  }
  if (changed) emit('computer-queue-change', queue);
  return changed;
}

export function moveComputerQueueEntries(moves, entriesById) {
  const destinations = applyComputerMoves(moves, entriesById);
  if (queue) {
    for (const list of [queue.entries, queue.originalEntries, queue.shuffleOrigin?.entries]) {
      if (!list) continue;
      for (const [index, entry] of list.entries()) {
        const id = destinations.get(entry.id);
        if (id && id !== entry.id) {
          const latest = entriesById.get(id);
          list[index] = latest && !entry.playlistKey && !cueTimingFields(entry)
            ? latest : { ...entry, ...latest, id };
        }
      }
    }
    for (const [from, to] of destinations) {
      if (queue.bookKey === JSON.stringify([from])) {
        queue.bookKey = JSON.stringify([to]);
        break;
      }
    }
  }
  return destinations;
}

function cueStartOf(entry) {
  if (entry?.cueStart == null) return null;
  const start = Number(entry.cueStart);
  return Number.isFinite(start) && start >= 0 ? start : null;
}

/** Display copy of a queue entry. Cue titles replace the file title while the queue keeps the original. */
export function playbackEntry(entry) {
  const cue = cueTimingFields(entry);
  if (!entry || !cue) return entry;
  return {
    ...entry,
    ...cue,
    ...(cue.cueTitle ? { title: cue.cueTitle } : {}),
    ...(cue.cuePerformer ? { artist: cue.cuePerformer } : {}),
    ...(cue.cueTrack != null && cue.cueTrack !== '' ? { track: cue.cueTrack } : {}),
  };
}

/**
 * 'advance' when playback has reached cueEnd. Ignores a seek that has not
 * landed yet, and a pregap boundary that is not actually after the start.
 */
export function computerCueAction(entry, currentTime, { seeking } = {}) {
  if (entry?.cueEnd == null || seeking) return null;
  const end = Number(entry.cueEnd);
  const start = Number(entry.cueStart);
  const time = Number(currentTime);
  if (!Number.isFinite(end) || !Number.isFinite(time)) return null;
  if (Number.isFinite(start) && end <= start) return null;
  if (Number.isFinite(start) && time + 0.3 < start) return null;
  if (time < end) return null;
  return 'advance';
}

/** What to do when the playing cue slice ends. Null while the slice should keep playing. */
export function advanceComputerCueQueue(queue, currentTime, options) {
  const index = queue?.index ?? 0;
  const entry = queue?.entries?.[index];
  if (computerCueAction(entry, currentTime, options) !== 'advance') return null;
  const next = queue.entries[index + 1];
  if (!next) return { action: 'stop', index };
  const startAt = cueStartOf(next);
  if (next.id === entry.id && startAt != null) return { action: 'seek', index: index + 1, startAt };
  return { action: 'advance', index: index + 1, ...(startAt != null ? { startAt } : {}) };
}

function playQueuedEntry(selection, { startAt, prepared, automatic = false, navigation, onSelectionRefusal } = {}) {
  const entry = selection.entries[selection.index];
  const view = playbackEntry(entry);
  const at = Number.isFinite(startAt) && startAt >= 0 ? startAt : cueStartOf(entry);
  const options = { computerQueue: selection, automatic, navigation };
  if (onSelectionRefusal) options.onSelectionRefusal = onSelectionRefusal;
  if (prepared) options.prepared = prepared;
  if (at != null) options.startAt = at;
  return selection.play(makeComputerItem(view), options);
}

export async function playComputerEntries(entries, startIndex, {
  shuffle, play = playerActions?.playItem, random = Math.random, startAt, bookKey, tunerOrigin, scope,
  onSelectionRefusal = pendingSelectionRefusal,
} = {}) {
  const chosen = entries[startIndex];
  if (!chosen) return;
  if (chosen.error) {
    const handled = playerActions?.showComputerSelectionMessage(chosen.error);
    onSelectionRefusal?.({ message: chosen.error, error: chosen.error, disconnected: isComputerFolderRefusal(chosen.error) });
    if (!handled) {
      return play(makeComputerItem(chosen), { computerRowError: chosen.error });
    }
    return;
  }
  const useShuffle = bookKey == null && (shuffle != null ? Boolean(shuffle) : shuffleMode)
    && !entries.some(isAudiobook);
  const resolvedScope = normalizeShuffleScope(scope ?? pendingScope);
  const originalEntries = [...entries];
  let order = [...entries];
  let index = startIndex;
  if (useShuffle) {
    order = shuffleOrder(order, startIndex, random);
    index = 0;
  }
  return playQueuedEntry({
    entries: order, originalEntries, index, play, failures: 0, bookKey,
    shuffled: useShuffle, scope: resolvedScope, ...(tunerOrigin ? { tunerOrigin } : {}),
  }, { startAt, onSelectionRefusal });
}

export function moveComputerQueue(offset, { automatic = false, prepared } = {}) {
  if (!queue?.entries[queue.index + offset]) return;
  cancelComputerAdvance();
  return playNextComputerQueueEntry(queue, { offset, automatic, skipped: false }, prepared) ?? playerActions?.stopComputerQueueAfterSkip();
}

export function playNextComputerQueueEntry(selection, navigation, prepared) {
  const { offset, automatic } = navigation;
  for (let index = selection.index + offset; selection.entries[index]; index += offset) {
    const entry = selection.entries[index];
    if (entry.error || (entry.ephemeral && !droppedEntry(entry.id))) {
      navigation.skipped = true;
      prepared = undefined;
      continue;
    }
    const advanceFrom = selection === queue ? { queue, entries: queue.entries } : selection.advanceFrom;
    return Promise.resolve(playQueuedEntry({ ...selection, index, failures: 0, advanceFrom }, { automatic, prepared, navigation }));
  }
}

export function resetComputerTrackFailures() {
  if (queue) queue.failures = 0;
}

export function computerTrackFailed(canAdvance) {
  if (!queue) return;
  queue.failures++;
  cancelComputerAdvance();
  if (queue.failures >= FAILURE_LIMIT || !queue.entries[queue.index + 1] || !canAdvance()) return;
  skipTimer = setTimeout(() => {
    skipTimer = null;
    if (canAdvance()) {
      queue.index++;
      Promise.resolve(playQueuedEntry(queue, { automatic: true })).catch(() => {});
    }
  }, SKIP_DELAY_MS);
}

const bookResumeId = (key) => `computer:book:${key}`;

// Keep the active file and its successors by id so a rescan can remove
// a part without sending the book back to its beginning.
function parseBookBookmark(saved) {
  if (!saved) return null;
  const [fileId, ...laterIds] = saved.partKey.startsWith('[') ? JSON.parse(saved.partKey) : [saved.partKey];
  return { position: saved.position, fileId, laterIds };
}

function readBookBookmark(key, fileIds = []) {
  const primary = parseBookBookmark(readPartResume(bookResumeId(key)));
  if (primary && (!fileIds.length || [primary.fileId, ...primary.laterIds].some((id) => fileIds.includes(id)))) {
    return primary;
  }
  if (fileIds.length) {
    const recovered = parseBookBookmark(findBookResumeByFileIds(fileIds));
    if (recovered) return recovered;
  }
  return primary;
}

function bookPartKey(entries, index) {
  const ids = entries.slice(index, index + 200).map(computerItemId);
  return ids.length === 1 ? ids[0] : JSON.stringify(ids);
}

function bookmarkIndex(entries, bookmark) {
  const indexById = new Map(entries.map((entry, index) => [computerItemId(entry), index]));
  for (const id of [bookmark.fileId, ...bookmark.laterIds]) {
    if (indexById.has(id)) return indexById.get(id);
  }
  return -1;
}

export function bookResumeIndex(book) {
  if (book.entries.length === 1) return 0;
  const bookmark = readBookBookmark(book.key, book.entries.map(computerItemId));
  if (!bookmark) return 0;
  return bookmarkIndex(book.entries, bookmark);
}

function readBookOrFileBookmark(bookKey, fileIds) {
  const bookmark = readBookBookmark(bookKey, fileIds);
  const fileId = fileIds.length === 1 ? fileIds[0] : null;
  if (bookmark || !fileId) return bookmark;
  const saved = readPartResume(fileId);
  return saved ? { fileId, position: saved.position, laterIds: [] } : null;
}

export function readBookResumeByKey(bookKey, fileId) {
  const saved = readBookOrFileBookmark(bookKey, fileId ? [fileId] : []);
  return saved?.position > 0 ? { fileId: saved.fileId, position: saved.position } : null;
}

export function bookResumeInfo(book) {
  const entries = book.entries;
  const saved = readBookOrFileBookmark(book.key, entries.map(computerItemId));
  if (!saved) return null;
  const index = bookmarkIndex(entries, saved);
  if (index < 0 || (index === 0 && !(saved.position > 0))) return null;
  const entry = entries[index];
  const fileId = computerItemId(entry);
  const position = fileId === saved.fileId ? saved.position : 0;
  const elapsed = entries.slice(0, index).reduce((sum, part) => sum + (Number(part.duration) || 0), position);
  const total = book.duration || 0;
  const progress = total > 0 ? Math.max(0, Math.min(1, elapsed / total)) : 0;
  const remaining = total > 0 ? Math.max(0, total - elapsed) : 0;
  return { index, entry, fileId, position, elapsed, total, progress, remaining };
}

export function bookPlaybackOptions(book) {
  return book?.key ? { bookKey: book.key } : {};
}

const longEnough = (duration, kind) => Number.isFinite(duration) && duration > (kind === 'video' ? 600 : 1_200);
const finished = (position, duration) => duration - position <= 30 || position / duration > 0.97;
const resumeStart = position => Math.max(0, position - 3);

// Read-only for virtual rows. A missing duration can be resolved at playback.
// Keep the actual bookmark as the label and the usual three seconds of lead-in.
export function computerVideoResume(entry) {
  if (entry?.kind !== 'video' || entry.ephemeral || entry.error || entry.missing || entry.offline) return null;
  const saved = readPartResume(computerItemId(entry));
  if (saved?.partKey !== FILE_PART || !(saved.position > 0)) return null;
  const duration = Number(entry.duration);
  if (duration > 0 && (!longEnough(duration, 'video') || finished(saved.position, duration))) return null;
  return { position: saved.position, startAt: resumeStart(saved.position) };
}

export function createComputerResume(item, kind, reportedDuration) {
  if (item._extra?.computer?.ephemeral) return { startPosition: () => 0, save() {}, clear() {} };
  const epoch = partResumeGeneration();
  const bookQueue = queue?.bookKey != null && computerItemId(queue.entries[queue.index]) === item.id ? queue : null;
  const metadata = item._extra?.computer;
  const itemBookKey = queue?.bookKey == null && metadata?.kind === 'Audiobook' ? metadata.bookKey : null;
  const book = Boolean(bookQueue || itemBookKey);
  const bookIndex = bookQueue?.index;
  const bookKey = () => {
    if (bookQueue) return bookQueue.bookKey;
    const current = playerActions?.getCurrentItem();
    return current?.id === item.id ? current._extra?.computer?.bookKey ?? itemBookKey : itemBookKey;
  };
  const bookmarkId = () => book ? bookResumeId(bookKey()) : item.id;
  const partKey = () => {
    if (bookQueue && !bookQueue.regrouped) return bookPartKey(bookQueue.entries, bookIndex);
    return book ? item.id : FILE_PART;
  };
  const bookmark = book ? readBookBookmark(bookQueue?.bookKey ?? itemBookKey, [item.id]) : readPartResume(item.id);
  const replacingPart = book && bookmark && bookmark.fileId !== item.id;
  const fileBookmark = book && !bookmark ? readPartResume(item.id) : null;
  const saved = book ? (bookmark?.fileId === item.id ? bookmark.position : fileBookmark?.position || 0)
    : bookmark?.partKey === FILE_PART ? bookmark.position : 0;
  let savedAt = -Infinity;
  const fileDuration = (duration) => Number.isFinite(duration) && duration > 0 ? duration : reportedDuration;
  const remember = (part, position) => rememberPartResume(bookmarkId(), part, position, epoch, book ? item.id : null);
  const clear = () => remember(null, 0);

  return {
    startPosition(elementDuration) {
      if (!saved) return 0;
      if (book) return resumeStart(saved);
      const duration = fileDuration(elementDuration);
      if (!Number.isFinite(duration)) return null;
      if (!longEnough(duration, kind) || finished(saved, duration)) {
        clear();
        return 0;
      }
      return resumeStart(saved);
    },
    save(media, force, advanced) {
      if (replacingPart && !advanced) return;
      const duration = fileDuration(media.duration);
      if ((!book && !longEnough(duration, kind)) || !Number.isFinite(media.currentTime) || media.currentTime < 0) return;
      const now = Date.now();
      if (!force && now - savedAt < RESUME_SAVE_MS) return;
      savedAt = now;
      remember(book || media.currentTime > 0 ? partKey() : null, media.currentTime);
    },
    clear(advanced) {
      if (replacingPart && !advanced) return;
      if (bookQueue?.entries[bookIndex + 1]) {
        remember(bookPartKey(bookQueue.entries, bookIndex + 1), 0);
      }
      else clear();
    },
  };
}
