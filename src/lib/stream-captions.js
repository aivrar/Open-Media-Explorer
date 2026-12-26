/**
 * Live and online video caption controller.
 *
 * Ensures at most one caption or subtitle TextTrack is showing at a time
 * (preventing doubled captions when a stream carries both CEA-608/708 closed
 * captions and WebVTT subtitles) and drives the player bar's Subtitles menu.
 */

let languageNames = null;

const ISO_639_2_TO_1 = {
  ara: 'ar', ces: 'cs', chi: 'zh', cze: 'cs', dan: 'da', deu: 'de', dut: 'nl',
  ell: 'el', eng: 'en', fin: 'fi', fra: 'fr', fre: 'fr', ger: 'de', gre: 'el',
  heb: 'he', hin: 'hi', hun: 'hu', ind: 'id', ita: 'it', jpn: 'ja', kor: 'ko',
  nld: 'nl', nor: 'no', pol: 'pl', por: 'pt', ron: 'ro', rum: 'ro', rus: 'ru',
  spa: 'es', swe: 'sv', tha: 'th', tur: 'tr', ukr: 'uk', vie: 'vi', zho: 'zh',
};

function normalizeLang(code) {
  const raw = typeof code === 'string' ? code.trim().toLowerCase().replace(/_/g, '-') : '';
  if (!raw) return '';
  const primary = raw.split('-')[0];
  return ISO_639_2_TO_1[primary] || primary;
}

function langsCompatible(a, b) {
  if (!a || !b) return true;
  return normalizeLang(a) === normalizeLang(b);
}

function isCea608Track(track) {
  return Boolean(track && (track.textTrack1 || track.textTrack2 || track.textTrack3 || track.textTrack4));
}

function isCaptionsCharacteristics(item) {
  const value = String(item?.characteristics || item?.attrs?.CHARACTERISTICS || '');
  return /transcribes-spoken-dialog/i.test(value) && /describes-music-and-sound/i.test(value);
}

function matchHlsSubtitleIndex(track, hlsList, usedIndices, candidateTrackCount) {
  if (!hlsList.length) return -1;
  const eligible = (item, idx) => {
    if (usedIndices.has(idx)) return false;
    if (track.kind === 'subtitles') return true;
    return track.kind === 'captions' && !isCea608Track(track) && isCaptionsCharacteristics(item);
  };
  const tLabel = String(track.label || '').trim().toLowerCase();
  const tLang = String(track.language || '').trim().toLowerCase();
  const tNorm = normalizeLang(tLang);
  const tDisplay = tLang ? languageLabel(tLang).trim().toLowerCase() : '';
  const find = (predicate) => hlsList.findIndex((item, idx) => eligible(item, idx) && predicate(item));

  // 1. Exact name with exact language, then compatible language (e.g. en / eng / en-US).
  let idx = find((item) => {
    const name = String(item?.name || '').trim().toLowerCase();
    const lang = String(item?.lang || '').trim().toLowerCase();
    return Boolean(tLabel && name && tLabel === name && tLang && lang && tLang === lang);
  });
  if (idx >= 0) return idx;

  idx = find((item) => {
    const name = String(item?.name || '').trim().toLowerCase();
    const lang = String(item?.lang || '').trim().toLowerCase();
    return Boolean(tLabel && name && tLabel === name && langsCompatible(tLang, lang));
  });
  if (idx >= 0) return idx;

  // 2. Exact name when one side omits language.
  idx = find((item) => {
    const name = String(item?.name || '').trim().toLowerCase();
    const lang = String(item?.lang || '').trim().toLowerCase();
    return Boolean(tLabel && name && tLabel === name && (!tLang || !lang));
  });
  if (idx >= 0) return idx;

  // 3. Matching primary language with empty label or display-name / code label (e.g. "English" vs "en").
  idx = find((item) => {
    const name = String(item?.name || '').trim().toLowerCase();
    const lang = String(item?.lang || '').trim().toLowerCase();
    const iNorm = normalizeLang(lang);
    const iDisplay = lang ? languageLabel(lang).trim().toLowerCase() : '';
    const nameDisplay = name ? languageLabel(name).trim().toLowerCase() : '';
    if (tNorm && iNorm && tNorm === iNorm) {
      return !tLabel || !name
        || tLabel === iDisplay || tLabel === nameDisplay
        || name === tDisplay || normalizeLang(tLabel) === iNorm || normalizeLang(name) === tNorm;
    }
    return Boolean(!tLang && tLabel && ((iDisplay && tLabel === iDisplay) || (nameDisplay && tLabel === nameDisplay)));
  });
  if (idx >= 0) return idx;

  // 4. Same normalized primary language fallback.
  idx = find((item) => {
    const lang = String(item?.lang || '').trim().toLowerCase();
    const iNorm = normalizeLang(lang);
    return Boolean(tNorm && iNorm && tNorm === iNorm);
  });
  if (idx >= 0) return idx;

  // 5. Single eligible track paired with a single HLS subtitle track.
  if (candidateTrackCount === 1 && hlsList.length === 1 && eligible(hlsList[0], 0)) {
    return 0;
  }
  return -1;
}

function languageLabel(code) {
  const trimmed = typeof code === 'string' ? code.trim() : '';
  if (!trimmed) return '';
  if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)?$/.test(trimmed)) {
    try {
      languageNames ||= new Intl.DisplayNames(['en'], { type: 'language' });
      const name = languageNames.of(trimmed);
      if (typeof name === 'string' && name && name.toLowerCase() !== trimmed.toLowerCase()) {
        return name;
      }
    } catch (_) {}
  }
  return trimmed;
}

export function isCaptionTrack(track) {
  return Boolean(track && (track.kind === 'subtitles' || track.kind === 'captions'));
}

export function listCaptionTracks(video) {
  const raw = video?.textTracks;
  if (!raw || typeof raw.length !== 'number') return [];
  const result = [];
  for (let i = 0; i < raw.length; i += 1) {
    const track = raw[i];
    if (isCaptionTrack(track)) result.push(track);
  }
  return result;
}

function baseTrackLabel(track, index) {
  const label = typeof track.label === 'string' ? track.label.trim() : '';
  if (label) return label;
  const lang = languageLabel(track.language);
  if (lang) return lang;
  return track.kind === 'captions' ? `Captions ${index + 1}` : `Subtitles ${index + 1}`;
}

export function describeCaptionTracks(tracks, hlsSubtitleTracks = null) {
  const baseLabels = tracks.map((track, index) => baseTrackLabel(track, index));
  const counts = new Map();
  for (const label of baseLabels) counts.set(label, (counts.get(label) || 0) + 1);

  const labels = baseLabels.map((label, index) => {
    if ((counts.get(label) || 0) <= 1) return label;
    const kind = tracks[index].kind;
    const hasBothKinds = tracks.some((other, otherIndex) => (
      otherIndex !== index && baseLabels[otherIndex] === label && other.kind !== kind
    ));
    if (hasBothKinds && kind === 'captions') return `${label} (CC)`;
    return label;
  });

  const finalCounts = new Map();
  for (const label of labels) finalCounts.set(label, (finalCounts.get(label) || 0) + 1);
  const seen = new Map();
  const hlsList = Array.isArray(hlsSubtitleTracks) ? hlsSubtitleTracks : [];
  const hasCaptionsHls = hlsList.some((item) => isCaptionsCharacteristics(item));
  const candidateTrackCount = tracks.filter((track) => (
    track.kind === 'subtitles' || (hasCaptionsHls && track.kind === 'captions' && !isCea608Track(track))
  )).length;
  const usedHlsIndices = new Set();

  return tracks.map((track, index) => {
    let label = labels[index];
    if ((finalCounts.get(label) || 0) > 1) {
      const num = (seen.get(label) || 0) + 1;
      seen.set(label, num);
      label = `${label} (${num})`;
    }
    const hlsIndex = matchHlsSubtitleIndex(track, hlsList, usedHlsIndices, candidateTrackCount);
    if (hlsIndex >= 0) usedHlsIndices.add(hlsIndex);
    return {
      id: `stream:${index}:${track.kind}:${track.id || track.label || track.language || index}`,
      track,
      label,
      hlsIndex,
    };
  });
}

/** Pick one winner when multiple tracks are showing at once. Prefers WebVTT
 *  subtitles over CEA-608/708 closed captions when both carry captions. */
export function pickSingleCaption(showing, preferredId = '') {
  if (!showing.length) return null;
  if (preferredId) {
    const keep = showing.find((entry) => entry.id === preferredId);
    if (keep) return keep;
  }
  return showing.find((entry) => entry.track.kind === 'subtitles' || entry.hlsIndex >= 0) || showing[0];
}

function normalizedCueText(cue) {
  return typeof cue?.text === 'string' ? cue.text.trim().replace(/\s+/g, ' ') : '';
}

/** Remove duplicate overlapping cues from a single TextTrack (for example when
 *  hls.js merges both WebVTT subtitles and embedded CEA-608/708 closed captions
 *  for the same language into one TextTrack). Keeps the `line === 'auto'` cue
 *  when present so captions render once at the standard bottom position. */
export function dedupeTrackCues(track) {
  const cues = track?.cues;
  if (!cues || typeof cues.length !== 'number' || cues.length < 2 || typeof track.removeCue !== 'function') {
    return 0;
  }
  const list = [];
  for (let i = 0; i < cues.length; i += 1) list.push(cues[i]);
  const toRemove = new Set();
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    if (toRemove.has(a)) continue;
    const textA = normalizedCueText(a);
    if (!textA) continue;
    for (let j = i + 1; j < list.length; j += 1) {
      const b = list[j];
      if (toRemove.has(b)) continue;
      if (normalizedCueText(b) !== textA) continue;
      const startDiff = Math.abs(Number(a.startTime) - Number(b.startTime));
      const overlaps = Number(a.startTime) < Number(b.endTime) && Number(b.startTime) < Number(a.endTime);
      if (!overlaps || startDiff > 0.75) continue;
      // Prefer keeping the standard bottom-positioned WebVTT cue (`line === 'auto'`).
      const aAuto = a.line === 'auto' || a.line === undefined;
      const bAuto = b.line === 'auto' || b.line === undefined;
      if (!aAuto && bAuto) {
        toRemove.add(a);
        break;
      }
      toRemove.add(b);
    }
  }
  for (const cue of toRemove) {
    try { track.removeCue(cue); } catch (_) {}
  }
  return toRemove.size;
}

export function createStreamCaptions(video, { onChoices = () => {}, onSelect = () => {}, isMirrored = () => false } = {}) {
  const isShowing = entry => entry.track.mode === 'showing' || isMirrored(entry.track);
  function applyTrackMode(entry, chosen) {
    const want = entry === chosen ? (isMirrored(entry.track) ? 'hidden' : 'showing') : 'disabled';
    if (entry.track.mode !== want) entry.track.mode = want;
  }
  let active = false;
  let hls = null;
  let dash = null;
  let entries = [];
  let selectedId = '';
  let lastSelectedId = '';
  let userPicked = false;
  let applying = false;
  let lastChoicesKey = '';
  const watchedTracks = new Set();
  const staleTracks = new WeakSet();

  function activeCaptionTracks() {
    const all = listCaptionTracks(video);
    const hlsList = Array.isArray(hls?.subtitleTracks) ? hls.subtitleTracks : [];
    const result = [];
    for (const track of all) {
      if (staleTracks.has(track)) {
        const hasCues = Boolean(track.cues && track.cues.length > 0);
        const revivedByHls = hlsList.length > 0
          && matchHlsSubtitleIndex(track, hlsList, new Set(), 0) >= 0;
        if (hasCues || track.mode === 'showing' || revivedByHls) {
          staleTracks.delete(track);
        } else {
          continue;
        }
      }
      result.push(track);
    }
    return result;
  }

  function onCueChange(event) {
    if (!active) return;
    dedupeTrackCues(event?.currentTarget || event?.target);
  }

  function unwatchTracks() {
    for (const track of watchedTracks) {
      track?.removeEventListener?.('cuechange', onCueChange);
    }
    watchedTracks.clear();
  }

  function watchTracks() {
    const current = new Set(entries.map((entry) => entry.track));
    for (const track of watchedTracks) {
      if (!current.has(track)) {
        track?.removeEventListener?.('cuechange', onCueChange);
        watchedTracks.delete(track);
      }
    }
    for (const track of current) {
      if (!watchedTracks.has(track)) {
        track?.addEventListener?.('cuechange', onCueChange);
        watchedTracks.add(track);
      }
      dedupeTrackCues(track);
    }
  }

  function publish(force = false) {
    const choices = entries.length
      ? [{ value: '', label: 'Off' }, ...entries.map(({ id, label }) => ({ value: id, label }))]
      : [];
    const key = JSON.stringify(choices);
    if (force || key !== lastChoicesKey) {
      lastChoicesKey = key;
      onChoices(choices);
    }
    onSelect(selectedId);
  }

  function applySelection() {
    if (!active) return;
    applying = true;
    try {
      const chosen = entries.find((entry) => entry.id === selectedId) || null;
      for (const entry of entries) {
        applyTrackMode(entry, chosen);
      }
      if (hls) {
        if (chosen && chosen.hlsIndex >= 0) {
          hls.subtitleDisplay = true;
          if (hls.subtitleTrack !== chosen.hlsIndex) hls.subtitleTrack = chosen.hlsIndex;
          for (const entry of entries) {
            applyTrackMode(entry, chosen);
          }
        } else if (!chosen) {
          hls.subtitleDisplay = false;
          if (hls.subtitleTrack !== -1) hls.subtitleTrack = -1;
        } else if (hls.subtitleTrack !== -1) {
          hls.subtitleDisplay = false;
          hls.subtitleTrack = -1;
        }
      }
      if (dash?.player && !chosen && typeof dash.player.setTextTrack === 'function') {
        try { dash.player.setTextTrack(-1); } catch (_) {}
      }
    } finally {
      applying = false;
    }
  }

  function sync() {
    if (!active || applying) return;
    entries = describeCaptionTracks(activeCaptionTracks(), hls?.subtitleTracks);
    watchTracks();
    if (!entries.length) {
      selectedId = '';
      publish();
      return;
    }
    if (userPicked) {
      if (selectedId && !entries.some((entry) => entry.id === selectedId)) {
        selectedId = '';
      }
      applySelection();
    } else {
      const showing = entries.filter(isShowing);
      if (showing.length > 1) {
        const winner = pickSingleCaption(showing, selectedId);
        selectedId = winner?.id || '';
        if (selectedId) lastSelectedId = selectedId;
        applySelection();
      } else if (showing.length === 1) {
        selectedId = showing[0].id;
        lastSelectedId = selectedId;
      } else {
        selectedId = '';
      }
    }
    publish();
  }

  function onNativeChange() {
    if (!active || applying) return;
    entries = describeCaptionTracks(activeCaptionTracks(), hls?.subtitleTracks);
    watchTracks();
    const showing = entries.filter(isShowing);
    userPicked = true;
    if (!showing.length) {
      selectedId = '';
    } else {
      const picked = showing.find((entry) => entry.id !== selectedId) || showing[0];
      selectedId = picked.id;
      lastSelectedId = selectedId;
    }
    applySelection();
    publish();
  }

  function onTrackAdd(event) {
    if (event?.track) staleTracks.delete(event.track);
    if (!active || applying) return;
    sync();
  }

  function onTrackRemove() {
    if (!active || applying) return;
    sync();
  }

  video?.textTracks?.addEventListener?.('addtrack', onTrackAdd);
  video?.textTracks?.addEventListener?.('removetrack', onTrackRemove);
  video?.textTracks?.addEventListener?.('change', onNativeChange);

  function select(value) {
    if (!active) return;
    userPicked = true;
    selectedId = entries.some((entry) => entry.id === value) ? value : '';
    if (selectedId) lastSelectedId = selectedId;
    applySelection();
    publish();
  }

  function toggle() {
    if (!active || !entries.length) return false;
    const next = selectedId
      ? ''
      : (entries.find((entry) => entry.id === lastSelectedId)?.id || entries[0].id);
    select(next);
    return true;
  }

  function attach({ hls: nextHls = null, dash: nextDash = null } = {}) {
    active = true;
    hls = nextHls;
    dash = nextDash;
    entries = [];
    selectedId = '';
    lastSelectedId = '';
    userPicked = false;
    lastChoicesKey = '';
    sync();
  }

  function reset() {
    const wasActive = active;
    active = false;
    unwatchTracks();
    if (wasActive) {
      for (const track of listCaptionTracks(video)) {
        staleTracks.add(track);
        if (track.mode !== 'disabled') {
          try { track.mode = 'disabled'; } catch (_) {}
        }
      }
    }
    hls = null;
    dash = null;
    entries = [];
    selectedId = '';
    lastSelectedId = '';
    userPicked = false;
    lastChoicesKey = '';
    if (wasActive) {
      onChoices([]);
      onSelect('');
    }
  }

  return {
    attach,
    sync,
    select,
    toggle,
    reset,
    isActive: () => active,
    hasTracks: () => active && entries.length > 0,
  };
}
