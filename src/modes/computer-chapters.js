export function normalizeChapters(chapters, duration = Infinity) {
  const byStart = new Map();
  for (const chapter of Array.isArray(chapters) ? chapters : []) {
    const { start, title } = chapter || {};
    if (!Number.isFinite(start) || start < 0 || start > Number.MAX_SAFE_INTEGER || start >= duration) continue;
    if (!byStart.get(start)?.title) {
      byStart.set(start, { start, title: typeof title === 'string' ? title.trim() : '' });
    }
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}

export function chapterSubtitle(chapters, index) {
  const chapter = chapters?.[index];
  if (!chapter) return '';
  return ['Chapter ' + (index + 1) + ' of ' + chapters.length, chapter.title].filter(Boolean).join(' \u00b7 ');
}

export function chapterIndexAt(chapters, time) {
  if (!Number.isFinite(time)) return -1;
  let start = 0;
  let end = chapters.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (chapters[middle].start <= time) start = middle + 1;
    else end = middle;
  }
  return start - 1;
}

// Follows the chapter that is playing in one book file. A clicked chapter is
// pinned until playback reaches it, another file plays, or pinMs passes, so
// the highlight moves at once. The poll runs only while this file is current
// (or a pin waits) and the page is visible.
export function createChapterTracker({
  chapters, fileId, playbackPosition, onChange, doc, intervalMs = 750, pinMs = 5000, now = () => Date.now(),
}) {
  let index = -1;
  let pinned = null;
  let timer = null;
  let destroyed = false;

  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function evaluate() {
    const live = playbackPosition?.();
    const current = live?.itemId === fileId;
    const liveIndex = current ? chapterIndexAt(chapters, live.position) : -1;
    if (pinned) {
      if (current) pinned.started = true;
      const switched = !current && (pinned.started || (live && live.itemId !== pinned.fromId));
      if (switched || (current && liveIndex === pinned.index) || now() - pinned.at >= pinMs) pinned = null;
    }
    const next = pinned?.index ?? liveIndex;
    if (next !== index) {
      index = next;
      onChange?.(index);
    }
    return current || pinned !== null;
  }

  function refresh() {
    if (destroyed) return;
    const active = evaluate() && !doc?.hidden;
    if (!active || destroyed) stopTimer();
    else if (timer === null) timer = setInterval(refresh, intervalMs);
  }

  doc?.addEventListener?.('visibilitychange', refresh);
  return {
    get index() { return index; },
    pin(nextIndex) {
      if (destroyed) return;
      pinned = { index: nextIndex, at: now(), fromId: playbackPosition?.()?.itemId, started: false };
      refresh();
    },
    clearPin() {
      pinned = null;
      refresh();
    },
    refresh,
    destroy() {
      destroyed = true;
      stopTimer();
      doc?.removeEventListener?.('visibilitychange', refresh);
    },
  };
}

export function chapterSteps(chapters, time) {
  const index = chapterIndexAt(chapters, time);
  const start = chapters[index]?.start;
  return {
    index,
    previous: time - start > 3 ? start : chapters[index - 1]?.start,
    next: Number.isFinite(time) ? chapters[index + 1]?.start : undefined,
  };
}
