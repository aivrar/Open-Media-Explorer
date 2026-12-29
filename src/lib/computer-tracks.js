import { loadComputerSubtitle } from './computer-client.js';
import {
  loadComputerTrackPrefs, preferredComputerSubtitle, rememberComputerTracks, validSubtitleKey,
} from './computer-track-prefs.js';
import { appDialogOpen } from './keyboard-overlays.js';
import { getState } from './state.js';
import { createStreamCaptions } from './stream-captions.js';

function formatNumberedTrackLabel(label, number) {
  const text = String(label ?? '');
  const redundant = new RegExp(`^Track\\s+${number}:\\s+(?=\\S)`, 'i');
  return text.replace(redundant, '');
}

function bindTrackMenu(button, menu, choose, video, { numbered = false } = {}) {
  if (!button || !menu) return { setRows() {}, select() {} };
  const doc = button.ownerDocument;
  let rows = [];
  let lastChoices = null;
  let focusOnOpen = 'checked';
  if (numbered) menu.classList?.add('is-numbered');
  const isOpen = () => menu.matches(':popover-open');
  const hide = (focus = false) => {
    if (isOpen()) menu.hidePopover();
    if (focus) button.focus();
  };
  const place = () => {
    const anchor = button.getBoundingClientRect();
    const bar = button.closest?.('#player-bar') ?? doc.getElementById?.('player-bar');
    const barRect = bar && !bar.hidden ? bar.getBoundingClientRect?.() : null;
    const clearanceTop = Number.isFinite(barRect?.top) && barRect.top > 0
      ? Math.min(anchor.top, barRect.top)
      : anchor.top;
    const { clientWidth, clientHeight } = doc.documentElement;
    const bottom = Math.max(8, clientHeight - clearanceTop + 8);
    menu.style.maxHeight = Math.max(120, Math.floor(clearanceTop - 20)) + 'px';
    const { width, height } = menu.getBoundingClientRect();
    const rightLimit = Math.max(8, clientWidth - width - 8);
    let left = Math.max(8, Math.min(anchor.left, rightLimit));
    const picture = !video.hidden && video.getBoundingClientRect?.();
    if (picture?.width && picture.height
        && picture.left < left + width && picture.right > left
        && picture.top < clientHeight - bottom && picture.bottom > clientHeight - bottom - height) {
      if (picture.left - width - 8 >= 8) left = picture.left - width - 8;
      else if (picture.right + 8 <= rightLimit) left = picture.right + 8;
    }
    menu.style.left = left + 'px';
    menu.style.bottom = bottom + 'px';
  };
  const view = doc.defaultView;
  view?.addEventListener('resize', () => { if (isOpen()) place(); });

  menu.addEventListener('toggle', () => {
    const open = isOpen();
    button.setAttribute('aria-expanded', String(open));
    if (!open) return;
    place();
    const checked = rows.find(({ row }) => row.getAttribute('aria-checked') === 'true');
    const target = focusOnOpen === 'last' ? rows.at(-1) : focusOnOpen === 'first' ? rows[0] : checked ?? rows[0];
    focusOnOpen = 'checked';
    target?.row.focus();
  });
  button.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (isOpen()) return;
    focusOnOpen = event.key === 'ArrowUp' ? 'last' : 'first';
    menu.showPopover({ source: button });
  });
  menu.addEventListener('keydown', (event) => {
    const current = rows.findIndex(({ row }) => row === doc.activeElement);
    switch (event.key) {
      case 'ArrowDown': rows[(current + 1) % rows.length]?.row.focus(); break;
      case 'ArrowUp': rows[(Math.max(0, current) + rows.length - 1) % rows.length]?.row.focus(); break;
      case 'Home': rows[0]?.row.focus(); break;
      case 'End': rows.at(-1)?.row.focus(); break;
      case 'Enter': rows[current]?.row.click(); break;
      case 'Escape': hide(true); break;
      case 'Tab': hide(true); return;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  return {
    setRows(choices, polling = false) {
      const signature = polling ? JSON.stringify(choices) : null;
      if (polling && signature === lastChoices) return;
      lastChoices = signature;
      hide();
      button.hidden = choices.length === 0;
      rows = choices.map(({ value, label }, index) => {
        const row = doc.createElement('button');
        row.type = 'button';
        row.tabIndex = -1;
        row.setAttribute('role', 'menuitemradio');
        const text = doc.createElement('span');
        text.textContent = numbered ? formatNumberedTrackLabel(label, index + 1) : label;
        const mark = doc.createElement('span');
        mark.setAttribute('aria-hidden', 'true');
        if (numbered) {
          const num = doc.createElement('span');
          num.className = 'player-track-num';
          num.setAttribute('aria-hidden', 'true');
          num.textContent = `${index + 1}.`;
          row.dataset.trackNumber = String(index + 1);
          row.append(text, num, mark);
        } else {
          row.append(text, mark);
        }
        row.addEventListener('click', () => {
          hide(true);
          choose(value);
        });
        return { row, mark, value };
      });
      menu.replaceChildren(...rows.map(({ row }) => row));
    },
    select(value, busy = false) {
      for (const item of rows) {
        const checked = item.value === value;
        item.row.setAttribute('aria-checked', String(checked));
        if (checked && busy) item.row.setAttribute('aria-busy', 'true');
        else item.row.removeAttribute('aria-busy');
        item.mark.textContent = checked ? (busy ? '\u2713 \u2026' : '\u2713') : '';
      }
    },
  };
}

function retryDelay(signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, 1_000);
    function cancel() {
      clearTimeout(timer);
      resolve();
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export function bindComputerTracks(video, getElement, { chooseAudio, showMessage, isMirrored = () => false }) {
  let id;
  let file;
  let sourceAttached = false;
  let subtitles = [];
  let key = '';
  let lastKey = '';
  let load = null;
  let vttUrl = '';
  let trackElement = null;
  let attaching = false;
  const subtitleButton = getElement('player-subtitles');
  const subtitleTitle = subtitleButton?.title;
  let mpvTracks = null;
  let mpvSubtitles = [];
  let mpvSubtitle = false;
  function chooseSubtitle(value) {
    if (mpvTracks) {
      const id = value === '' || value === false ? false : value;
      mpvSubtitle = id;
      subtitleMenu.select(id === false ? '' : id);
      mpvTracks.onSubtitle?.(id);
      return;
    }
    if (streamCaptions.isActive()) streamCaptions.select(value);
    else selectSubtitle(value, true);
  }
  function chooseAudioTrack(value) {
    if (mpvTracks) {
      audioMenu.select(value);
      mpvTracks.onAudio?.(value);
      return;
    }
    chooseAudio(value);
  }
  const subtitleMenu = bindTrackMenu(subtitleButton, getElement('player-subtitles-menu'), chooseSubtitle, video);
  const streamCaptions = createStreamCaptions(video, {
    isMirrored,
    onChoices(choices) {
      subtitleMenu.setRows(choices);
      if (subtitleButton) {
        subtitleButton.removeAttribute('aria-busy');
        subtitleButton.title = subtitleTitle;
      }
    },
    onSelect(value) {
      subtitleMenu.select(value, false);
    },
  });
  const audioMenu = bindTrackMenu(
    getElement('player-audio'), getElement('player-audio-menu'), chooseAudioTrack, video, { numbered: true },
  );

  function removeTrack() {
    const track = trackElement;
    trackElement = null;
    track?.remove();
  }

  function detach() {
    sourceAttached = false;
    removeTrack();
  }

  function clearSubtitle() {
    load?.abort();
    load = null;
    removeTrack();
    if (vttUrl) URL.revokeObjectURL(vttUrl);
    vttUrl = '';
  }

  function updateSubtitleSelection() {
    const busy = load !== null;
    subtitleMenu.select(key, busy);
    if (subtitleButton) {
      if (busy) subtitleButton.setAttribute('aria-busy', 'true');
      else subtitleButton.removeAttribute('aria-busy');
      subtitleButton.title = busy ? 'Loading subtitles...' : subtitleTitle;
    }
  }

  function subtitleFailed(error) {
    if ((error?.status === 404 || error?.status === 422) && !error.retryable
        && file && loadComputerTrackPrefs().files.get(file)?.subtitle === key) {
      rememberComputerTracks(file, { subtitle: undefined });
    }
    clearSubtitle();
    key = '';
    updateSubtitleSelection();
    const fallback = 'This subtitle cannot be read.';
    const message = error?.status && error.message !== 'Local control request failed.' && error.message;
    showMessage(message || fallback);
  }

  function disableStaleTracks(keep) {
    const list = video.textTracks;
    if (!list || typeof list.length !== 'number') return;
    for (let i = 0; i < list.length; i += 1) {
      const candidate = list[i];
      if (!candidate || candidate === keep) continue;
      if ((candidate.kind === 'subtitles' || candidate.kind === 'captions') && candidate.mode !== 'disabled') {
        candidate.mode = 'disabled';
      }
    }
  }

  function attachTrack() {
    if (!sourceAttached || trackElement || !vttUrl) return;
    const subtitle = subtitles.find((item) => item.key === key);
    if (!subtitle) return;
    const track = (video.ownerDocument ?? document).createElement('track');
    track.kind = 'subtitles';
    track.label = subtitle.label;
    track.srclang = subtitle.language || '';
    track.default = true;
    track.src = vttUrl;
    track.addEventListener('error', () => { if (trackElement === track) subtitleFailed(); });
    attaching = true;
    try {
      trackElement = track;
      video.appendChild(track);
      disableStaleTracks(track.track);
      if (track.track) track.track.mode = 'showing';
    } finally {
      attaching = false;
    }
  }

  async function fetchSubtitle(controller, requested) {
    const { signal } = controller;
    try {
      for (let retries = 0; ; retries++) {
        signal.throwIfAborted();
        const entry = id;
        try {
          const text = await loadComputerSubtitle(entry, requested, { signal });
          signal.throwIfAborted();
          vttUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt;charset=utf-8' }));
          load = null;
          attachTrack();
          updateSubtitleSelection();
          return;
        } catch (error) {
          if (!signal.aborted && entry !== id) continue;
          if (signal.aborted || error?.status !== 503 || !error?.retryable || retries >= 5) throw error;
          await retryDelay(signal);
        }
      }
    } catch (error) {
      if (!signal.aborted) subtitleFailed(error);
    }
  }

  function selectSubtitle(value, manual = false) {
    const subtitle = subtitles.find((item) => item.key === value);
    if (value && !subtitle) return;
    if (manual) rememberComputerTracks(file, { subtitle: value }, { subtitle: subtitle?.language || '' });
    if (value === key) return;
    clearSubtitle();
    key = value;
    if (subtitle) {
      lastKey = value;
      load = new AbortController();
      fetchSubtitle(load, key);
    }
    updateSubtitleSelection();
  }

  video.textTracks?.addEventListener('change', () => {
    if (attaching) return;
    const track = trackElement?.track;
    if (track && track.mode !== 'showing' && !isMirrored(track)) selectSubtitle('', true);
  });

  (video.ownerDocument ?? document).addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.isComposing
        || event.ctrlKey || event.altKey || event.metaKey || event.key?.toLowerCase() !== 'c') return;
    const target = event.target;
    if (target?.isContentEditable || target?.closest?.('textarea, select')) return;
    if (target?.tagName === 'INPUT'
        && ['text', 'search', 'url', 'email', 'password', 'number'].includes(target.type ?? 'text')) return;
    if (getState().mode === 'visualizer' || appDialogOpen(video.ownerDocument ?? document)) return;
    if (mpvTracks) {
      if (!mpvTracks.onSubtitle || !mpvSubtitles.length) return;
      event.preventDefault();
      const index = mpvSubtitles.findIndex(track => track.id === mpvSubtitle);
      chooseSubtitle(mpvSubtitles[index + 1]?.id ?? false);
      return;
    }
    if (!subtitles.length && !streamCaptions.hasTracks()) return;
    event.preventDefault();
    if (streamCaptions.hasTracks()) {
      streamCaptions.toggle();
      return;
    }
    selectSubtitle(key ? '' : lastKey || subtitles.find((item) => item.default)?.key || subtitles[0].key, true);
  });

  function reset() {
    mpvTracks = null;
    streamCaptions.reset();
    detach();
    clearSubtitle();
    id = file = undefined;
    key = lastKey = '';
    subtitles = [];
    subtitleMenu.setRows([]);
    updateSubtitleSelection();
    audioMenu.setRows([]);
  }

  return {
    detach,
    attach() {
      sourceAttached = true;
      attachTrack();
    },
    attachStream(stream) {
      reset();
      streamCaptions.attach(stream);
    },
    syncStream() {
      streamCaptions.sync();
    },
    reset,
    rekey(entry, fingerprint) {
      if (id === undefined) return;
      id = entry;
      file = fingerprint;
    },
    setMpvTracks(status, handlers) {
      mpvTracks = handlers || {};
      const audio = Array.isArray(status?.audio_tracks) ? status.audio_tracks : [];
      const subs = Array.isArray(status?.subtitle_tracks) ? status.subtitle_tracks : [];
      const labelFor = (track, index) => {
        const title = String(track?.title || '').trim();
        const lang = String(track?.lang || '').trim();
        return title || lang || `Track ${index + 1}`;
      };
      audioMenu.setRows(audio.map((track, index) => ({ value: track.id, label: labelFor(track, index) })), true);
      audioMenu.select(status?.current_audio);
      subtitleMenu.setRows(subs.length ? [{ value: '', label: 'Off' },
        ...subs.map((track, index) => ({ value: track.id, label: labelFor(track, index) }))] : [], true);
      const currentSub = status?.current_subtitle == null || status?.current_subtitle === false
        ? '' : status.current_subtitle;
      mpvSubtitles = subs;
      mpvSubtitle = currentSub === '' ? false : currentSub;
      subtitleMenu.select(currentSub);
    },
    clearMpvTracks() {
      if (!mpvTracks) return;
      mpvTracks = null;
      subtitleMenu.setRows([]);
      audioMenu.setRows([]);
    },
    update(entry, fingerprint, media) {
      streamCaptions.reset();
      const sameFile = id === entry && file === fingerprint;
      if (!sameFile) reset();
      id = entry;
      file = fingerprint;
      subtitles = (media.subtitles ?? []).filter((item) => validSubtitleKey(item.key));
      const audio = media.audio_tracks ?? [];
      if (!subtitles.some((item) => item.key === lastKey)) lastKey = '';
      subtitleMenu.setRows(subtitles.length ? [{ value: '', label: 'Off' },
        ...subtitles.map((item) => ({ value: item.key, label: item.label }))] : []);
      audioMenu.setRows(audio.length > 1 ? audio.map((item) => ({ value: item.index, label: item.label })) : []);
      audioMenu.select(audio.find((item) => item.selected)?.index);
      const prefs = loadComputerTrackPrefs();
      const saved = prefs.files.get(file)?.subtitle;
      if (saved && !subtitles.some((item) => item.key === saved)) {
        rememberComputerTracks(file, { subtitle: undefined });
      }
      const selected = sameFile ? (subtitles.some((item) => item.key === key) ? key : '')
        : preferredComputerSubtitle(prefs, file, subtitles, audio);
      selectSubtitle(selected);
      updateSubtitleSelection();
    },
  };
}
