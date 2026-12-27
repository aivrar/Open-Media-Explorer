// Window fallback. Book extras, playlist covers, Computer playlists and
// internal reorders can claim their drops before this bubbling listener.
import { mediaFiles } from './computer-dropped-files.js';
import { blockComputerDragOnField, isInternalComputerDrag } from './computer-selection.js';

const PLAYLIST_NAME = /\.(m3u8?|pls|xspf|json|csv|cue)$/i;
const PICTURE_NAME = /\.(png|jpe?g|jfif|webp|gif|svgz?|bmp|ico|avif|tiff?|heic)$/i;
const HINT_TEXT = 'Drop a playlist file (.m3u, .m3u8, .pls, .xspf, .json, .csv or .cue) to import it into My Playlists';
const REJECT_TEXT = 'Only .m3u, .m3u8, .pls, .xspf, .json, .csv or .cue playlist files can be dropped here.';
const REJECT_SHOW_MS = 3500;
const PICTURE_REJECT_SHOW_MS = 6000;
const PICTURE_REJECT_LONG_SHOW_MS = 8000;
const PICTURE_TARGET_TEXT = "Drop to set this station's picture";

/** True when a drag carries files from outside the page (not text or links). */
export function carriesFiles(dataTransfer) {
  const types = dataTransfer?.types;
  if (!types) return false;
  return typeof types.includes === 'function' ? types.includes('Files') : [...types].includes('Files');
}

/** True when a file drag carries a picture and no playlist (what the browser
 *  tells while dragging: the files' types, not their names). */
export function carriesPicture(dataTransfer) {
  const items = Array.from(dataTransfer?.items || []).filter((item) => item?.kind === 'file');
  const types = items.map((item) => String(item.type || '').toLowerCase());
  return types.some((type) => type.startsWith('image/'))
    && !types.some((type) => /mpegurl|scpls|xspf|json|csv/.test(type));
}

/** The first dropped playlist file (see PLAYLIST_NAME), or null. */
export function pickPlaylistFile(files) {
  for (const file of Array.from(files || [])) {
    if (file && PLAYLIST_NAME.test(file.name || '')) return file;
  }
  return null;
}

/** True for a file meant as a picture (by its type or name); the server
 *  decides by its content whether it is one it can use. */
export function isPictureFile(file) {
  if (!file) return false;
  const type = typeof file.type === 'string' ? file.type.toLowerCase() : '';
  return type.startsWith('image/') || PICTURE_NAME.test(String(file.name || ''));
}

/** The first dropped file meant as a picture, or null. */
export function pickPictureFile(files) {
  for (const file of Array.from(files || [])) if (isPictureFile(file)) return file;
  return null;
}

function mediaHint(event) {
  const { files, items } = event.dataTransfer;
  // File names are normally hidden until drop. MIME can also be empty.
  const types = Array.from(items || []).filter(item => item.kind === 'file').map(item => item.type || '');
  const computer = event.target?.closest?.('.computer-playlist-pill, .computer-playlist-view')?.dataset;
  const name = computer?.playlistName;
  const playlist = pickPlaylistFile(files);
  if (name && (playlist ? /\.(m3u8?|cue)$/i.test(playlist.name) : types.some(type => /mpegurl/i.test(type)))) {
    if (computer.playlistLocked === 'true') return 'Unlock "' + name + '" to import a playlist';
    return 'Drop to add local tracks to "' + name + '"';
  }
  if (playlist || types.some(type => /mpegurl|scpls|xspf|json|csv/i.test(type))) return HINT_TEXT;
  const media = mediaFiles(files).length || types.some(type => /^(audio|video)\//i.test(type));
  if (media && name) return 'Drop to add to "' + name + '"';
  const unknown = types.some(type => !type || type === 'application/octet-stream');
  const favoritesTarget = Boolean(event.target?.closest?.('[data-favorites-drop="true"]'));
  if (favoritesTarget && (media || unknown)) {
    return 'Drop audio or video files to add to Favorites (uncatalogued files open in a playlist)';
  }
  if (media) return 'Drop audio or video files to open them in a Computer playlist';
  return unknown
    ? 'Drop audio or video to open a Computer playlist, or a playlist file to import it' : HINT_TEXT;
}

export function initPlaylistDrop({
  onPlaylist, onMedia = null, onPicture = null, getPictureTarget = null,
  target = globalThis.window, documentImpl = globalThis.document,
} = {}) {
  if (!target?.addEventListener || !documentImpl?.body) return () => {};
  const hint = documentImpl.createElement('div');
  hint.className = 'drop-hint';
  hint.hidden = true;
  hint.setAttribute('role', 'status');
  hint.setAttribute('aria-live', 'polite');
  documentImpl.body.appendChild(hint);
  const announcement = onPicture ? documentImpl.createElement('span') : null;
  if (announcement) {
    announcement.className = 'sr-only';
    announcement.setAttribute('role', 'status');
    announcement.setAttribute('aria-live', 'polite');
    documentImpl.body.appendChild(announcement);
  }
  let hideTimer = null;
  let pictureTarget = null;
  let disposed = false;
  let pictureRejected = false;
  let dropGeneration = 0;
  const clearDrag = () => {
    highlight(null);
    if (!hint.classList.contains('is-rejected')) hide();
  };

  const highlight = (next) => {
    if (next === pictureTarget) return;
    pictureTarget?.classList.remove('is-picture-drop-target');
    pictureTarget?.removeAttribute('data-picture-drop-label');
    pictureTarget = next;
    pictureTarget?.setAttribute('data-picture-drop-label', PICTURE_TARGET_TEXT);
    pictureTarget?.classList.add('is-picture-drop-target');
  };

  const show = (text, rejected = false) => {
    if (pictureRejected) hide();
    clearTimeout(hideTimer);
    hideTimer = null;
    hint.textContent = text;
    hint.classList.toggle('is-rejected', rejected);
    hint.hidden = false;
  };
  const hide = () => {
    clearTimeout(hideTimer);
    hideTimer = null;
    hint.hidden = true;
    if (pictureRejected) {
      pictureRejected = false;
      hint.removeAttribute('aria-hidden');
      announcement.textContent = '';
    }
  };
  const showFor = (text, rejected, ms) => {
    show(text, rejected);
    hideTimer = setTimeout(hide, ms);
  };

  const onDragStart = () => {
    // A new in-page drag supersedes any unfinished external hover or upload notice.
    dropGeneration += 1;
    clearDrag();
  };
  const onDragOver = (event) => {
    if (blockComputerDragOnField(event)) return;
    if (isInternalComputerDrag(event.dataTransfer) || !carriesFiles(event.dataTransfer)) return;
    dropGeneration += 1;
    // Required for the drop event to fire at all, and stops the default
    // "open this file" behaviour.
    event.preventDefault();
    try { event.dataTransfer.dropEffect = 'copy'; } catch (_) {}
    const message = onMedia ? mediaHint(event) : HINT_TEXT;
    if (onPicture && Array.from(event.dataTransfer.items || []).some(item => item.kind === 'file' && isPictureFile(item))) {
      const next = getPictureTarget?.(event.target) || null;
      if (next || (message === HINT_TEXT && carriesPicture(event.dataTransfer))) {
        highlight(next);
        hide();
        try { event.dataTransfer.dropEffect = next ? 'copy' : 'none'; } catch (_) {}
        return;
      }
    }
    highlight(null);
    if (hint.hidden || hint.classList.contains('is-rejected') || hint.textContent !== message) show(message);
  };
  const onDragLeave = (event) => {
    if (!event.relatedTarget) clearDrag();
  };
  const onPointerDown = () => {
    if (pictureRejected) hide();
  };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    dropGeneration += 1;
    if (pictureRejected) hide();
    else clearDrag();
  };
  // Capture runs even when a playlist pill or the playlist view calls
  // stopPropagation() on drop, which used to leave the hint up forever.
  const onDropCapture = (event) => {
    dropGeneration += 1;
    clearDrag();
    // Preserve the payload until a Computer drop target has read it.
    if (isInternalComputerDrag(event.dataTransfer)) event.preventDefault();
  };
  const onDrop = async (event) => {
    if (isInternalComputerDrag(event.dataTransfer)) {
      highlight(null);
      hide();
      return;
    }
    if (!carriesFiles(event.dataTransfer)) return;
    if (event.defaultPrevented) {
      highlight(null);
      hide();
      return;
    }
    event.preventDefault();
    highlight(null);
    const generation = ++dropGeneration;
    const file = pickPlaylistFile(event.dataTransfer.files);
    const picture = onPicture && pickPictureFile(event.dataTransfer.files);
    const media = !file && onMedia ? mediaFiles(event.dataTransfer.files) : [];
    if (picture && ((!file && !media.length) || getPictureTarget?.(event.target))) {
      hide();
      announcement.textContent = '';
      try {
        const result = await onPicture(picture, event.target);
        if (disposed || generation !== dropGeneration || !result?.text) return;
        if (result.rejected) {
          const duration = result.text.length > 80 ? PICTURE_REJECT_LONG_SHOW_MS : PICTURE_REJECT_SHOW_MS;
          showFor(result.text, true, duration);
          pictureRejected = true;
          hint.setAttribute('aria-hidden', 'true');
          announcement.textContent = result.text;
        } else if (!pictureRejected) announcement.textContent = result.text;
      } catch (error) {
        console.warn('Dropped picture failed:', error);
      }
      return;
    }
    if (media.length) {
      hide();
      onMedia(media, event.dataTransfer.files.length - media.length);
      return;
    }
    if (!file) {
      showFor(onMedia ? 'Drop an audio, video or playlist file here.' : REJECT_TEXT, true, REJECT_SHOW_MS);
      return;
    }
    hide();
    Promise.resolve()
      .then(() => onPlaylist?.(file))
      .catch((error) => console.warn('Dropped playlist import failed:', error));
  };

  // A drag that ends without dragend/drop (a stuck banner) clears on the
  // next ordinary pointer move. Pointer events do not fire during the drag.
  const onPointerMove = (event) => {
    if (!pictureTarget && (hint.hidden || hint.classList.contains('is-rejected'))) return;
    if (event.buttons === 0) clearDrag();
  };

  target.addEventListener('dragstart', onDragStart, true);
  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('dragover', onDragOver, true);
  target.addEventListener('dragleave', onDragLeave, true);
  target.addEventListener('drop', onDropCapture, true);
  target.addEventListener('drop', onDrop);
  target.addEventListener('dragend', clearDrag, true);
  target.addEventListener('blur', clearDrag);
  target.addEventListener('pointermove', onPointerMove);
  if (onPicture) {
    target.addEventListener('pointerdown', onPointerDown);
  }
  return () => {
    disposed = true;
    hide();
    highlight(null);
    announcement?.remove?.();
    if (onPicture) {
      target.removeEventListener('pointerdown', onPointerDown);
    }
    target.removeEventListener('dragstart', onDragStart, true);
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('dragover', onDragOver, true);
    target.removeEventListener('dragleave', onDragLeave, true);
    target.removeEventListener('drop', onDropCapture, true);
    target.removeEventListener('drop', onDrop);
    target.removeEventListener('dragend', clearDrag, true);
    target.removeEventListener('blur', clearDrag);
    target.removeEventListener('pointermove', onPointerMove);
    hint.remove?.();
  };
}
