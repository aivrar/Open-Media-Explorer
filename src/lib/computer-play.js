import { normalizeChapters } from '../modes/computer-chapters.js';
import { fileName, formatDetails, formatLabel } from './computer-catalog.js';
import { makeItem } from './item-model.js';
import { partResumeGeneration, readPartResume, rememberPartResume } from './part-resume.js';
import { playItem } from './player.js';

const FILE_PART = 'file';
const RESUME_SAVE_MS = 15_000;
const SKIP_DELAY_MS = 2_000;
const FAILURE_LIMIT = 3;
let queue = null;
let skipTimer = null;

export function makeComputerItem(entry) {
  const type = entry.kind === 'video' ? 'video' : 'audio';
  const { id, artist = '', album = '', duration = null } = entry;
  const chapters = normalizeChapters(entry.chapters);
  return makeItem({
    id: `computer:${id}`, source: 'computer', type, stream_kind: type,
    delivery: 'on-demand', title: entry.title || fileName(entry), year: entry.year,
    description: type === 'video' ? '' : [artist, album].filter(Boolean).join(' \u00B7 '),
    _extra: { computer: {
      id, artist, album, duration, format: formatLabel(entry), formatDetails: formatDetails(entry),
      ...(chapters.length ? { chapters } : {}),
    } },
  });
}

export function computerSubtitle(item) {
  return item.type === 'video' ? 'Video' : item.description;
}

export function computerOpenMessage(error) {
  if (error?.code === 'COMPUTER_FILE_GONE') return 'That file is no longer there.';
  if (error?.code === 'COMPUTER_FOLDER_OFFLINE') return 'That folder is not connected.';
  return 'This file could not be opened.';
}

export function isComputerFormatError(mediaError, playError) {
  return mediaError?.code === 3 || mediaError?.code === 4 || playError?.name === 'NotSupportedError';
}

export function cancelComputerAdvance() {
  clearTimeout(skipTimer);
  skipTimer = null;
}

export function clearComputerQueue() {
  cancelComputerAdvance();
  queue = null;
}

export function computerQueueState() {
  return queue;
}

function playQueuedEntry(startAt) {
  const options = { computerQueue: queue };
  if (Number.isFinite(startAt) && startAt >= 0) options.startAt = startAt;
  return queue.play(makeComputerItem(queue.entries[queue.index]), options);
}

export async function playComputerEntries(entries, startIndex, {
  shuffle = false, play = playItem, random = Math.random, startAt, bookKey,
} = {}) {
  const chosen = entries[startIndex];
  if (!chosen) return;
  clearComputerQueue();
  const order = [...entries];
  let index = startIndex;
  if (shuffle) {
    order.splice(startIndex, 1);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    order.unshift(chosen);
    index = 0;
  }
  queue = { entries: order, index, play, failures: 0, bookKey };
  return playQueuedEntry(startAt);
}

export function moveComputerQueue(offset, { automatic = false } = {}) {
  if (!queue?.entries[queue.index + offset]) return;
  cancelComputerAdvance();
  if (!automatic) queue.failures = 0;
  queue.index += offset;
  return playQueuedEntry();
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
    if (canAdvance()) Promise.resolve(moveComputerQueue(1, { automatic: true })).catch(() => {});
  }, SKIP_DELAY_MS);
}

const bookResumeId = (key) => `computer:book:${key}`;

export function bookResumeIndex(book) {
  if (book.entries.length < 2) return 0;
  const bookmark = readPartResume(bookResumeId(book.key));
  return bookmark ? Math.max(0, book.entries.findIndex((entry) => `computer:${entry.id}` === bookmark.partKey)) : 0;
}

export function createComputerResume(item, kind, reportedDuration) {
  const epoch = partResumeGeneration();
  const book = queue?.bookKey != null && `computer:${queue.entries[queue.index].id}` === item.id;
  const id = book ? bookResumeId(queue.bookKey) : item.id;
  const partKey = book ? item.id : FILE_PART;
  const nextPart = book && queue.entries[queue.index + 1]?.id;
  const bookmark = readPartResume(id);
  const saved = bookmark?.partKey === partKey ? bookmark.position : 0;
  let savedAt = -Infinity;
  const fileDuration = (duration) => Number.isFinite(duration) && duration > 0 ? duration : reportedDuration;
  const longEnough = (duration) => Number.isFinite(duration) && duration > (kind === 'video' ? 600 : 1_200);
  const finished = (position, duration) => duration - position <= 30 || position / duration > 0.97;
  const clear = () => rememberPartResume(id, null, 0, epoch);

  return {
    startPosition(elementDuration) {
      if (!saved) return 0;
      if (book) return Math.max(0, saved - 3);
      const duration = fileDuration(elementDuration);
      if (!Number.isFinite(duration)) return null;
      if (!longEnough(duration) || finished(saved, duration)) {
        clear();
        return 0;
      }
      return Math.max(0, saved - 3);
    },
    save(media, force) {
      const duration = fileDuration(media.duration);
      if ((!book && !longEnough(duration)) || !Number.isFinite(media.currentTime) || media.currentTime < 0) return;
      const now = Date.now();
      if (!force && now - savedAt < RESUME_SAVE_MS) return;
      savedAt = now;
      rememberPartResume(id, book || media.currentTime > 0 ? partKey : null, media.currentTime, epoch);
    },
    clear() {
      if (nextPart) rememberPartResume(id, `computer:${nextPart}`, 0, epoch);
      else clear();
    },
  };
}
