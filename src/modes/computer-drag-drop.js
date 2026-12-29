import { mediaFiles, skippedDropMessage } from '../lib/computer-dropped-files.js';
import { isM3uFileName, matchComputerM3u } from '../lib/computer-m3u.js';
import { pickPlaylistFile } from '../lib/playlist-drop.js';
import { makeComputerItem } from '../lib/computer-play.js';
import { isCueFileName, matchCueTracks, parseCueSheet } from '../lib/cue-sheet.js';
import {
  addComputerSessionPlaylistItems, captureComputerDrop, computerSessionPlaylist, computerSessionPlaylists,
  createComputerSessionPlaylist, ensureComputerSessionPlaylists, renameComputerSessionPlaylist,
  reorderComputerSessionPlaylistItems,
} from '../lib/computer-session-playlists.js';
import {
  blockComputerDragOnField, clearComputerDragPayload, isInternalComputerDrag, peekComputerDragPayload,
  readComputerDragPayload,
} from '../lib/computer-selection.js';
import { addFavorites, getState, saveSettings, withComputerStars } from '../lib/state.js';

// Session playlists can be saved after Computer closes. Keep the writer
// outside the controller so it cannot retain the detached toolbar and panel.
function saveSessionPlaylists({ appState, onError }, locked) {
  if (appState === getState) {
    const saved = saveSettings({ computerSessionPlaylists: locked });
    if (!saved) onError?.('Playlist changes could not be saved. Check available profile space.');
    return saved;
  }
  const state = appState();
  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  state.settings.computerSessionPlaylists = locked;
}

export function createComputerDropController({
  doc, win, signal, chips, element, button, selection, preferences,
  appState, ensureComputerLibrary, getSnapshot, getScreen, showPlaylist, showFavorites, toggleClass,
}) {
  const personal = element('div', 'computer-personal-strip');
  personal.setAttribute('role', 'group');
  personal.setAttribute('aria-label', 'Personal collections');
  const favoritesChip = button('Favorites', showFavorites, 'chip');
  const playlistPills = element('div', 'computer-playlist-pills');
  playlistPills.setAttribute('role', 'group');
  playlistPills.setAttribute('aria-label', 'Session playlists');
  const addPlaylist = button('+ New playlist', () => {
    const created = createComputerSessionPlaylist();
    showPlaylist(created.id);
  }, 'chip computer-playlist-add');
  addPlaylist.title = 'New session playlist';
  const playlistStatus = element('span', 'computer-playlist-status');
  playlistStatus.setAttribute('role', 'status');
  playlistStatus.setAttribute('aria-live', 'polite');
  const tray = element('div', 'computer-playlist-tray');
  tray.setAttribute('role', 'group');
  tray.setAttribute('aria-label', 'Playlists');
  const playlistLabel = element('span', 'computer-playlist-label');
  playlistLabel.textContent = 'Playlists';
  tray.append(playlistLabel, playlistPills, addPlaylist);
  personal.append(favoritesChip, tray);
  // Committing a long name on mousedown can move the next pill away before
  // mouseup. Let the click choose its target before focus commits the edit.
  chips.addEventListener('mousedown', (event) => {
    if (event.button === 0 && doc.activeElement?.matches?.('.computer-playlist-rename')
      && event.target.closest('button')) event.preventDefault();
  });
  chips.addEventListener('click', (event) => {
    if (doc.activeElement?.matches?.('.computer-playlist-rename')) event.target.closest('button')?.focus();
  }, true);
  let resetDropTarget = null;
  const droppedTracks = new WeakMap();
  bindDrop(addPlaylist, (event) => { void receiveDrop(event, null); });
  favoritesChip.setAttribute('data-favorites-drop', 'true');
  bindDrop(favoritesChip, (event) => { void receiveFavoritesDrop(event); });

  const playlistWriter = { appState, onError: toast };
  ensureComputerSessionPlaylists(
    () => appState().settings?.computerSessionPlaylists,
    saveSessionPlaylists.bind(null, playlistWriter),
  );
  let statusTimer = null;
  let pillSignature = '';
  let favoritesDropSequence = 0;
  let destroyed = false;

  function toast(message) {
    if (signal.aborted) return;
    playlistStatus.textContent = message;
    if (statusTimer != null) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      statusTimer = null;
      if (playlistStatus.textContent === message) playlistStatus.textContent = '';
    }, 4000);
    statusTimer?.unref?.();
  }

  function missingMessage(missing) {
    if (!missing?.length) return '';
    const shown = missing.slice(0, 3).join(', ');
    const extra = missing.length > 3 ? ` (+${missing.length - 3} more)` : '';
    return `Could not find: ${shown}${extra}.`;
  }

  function addedMessage(name, added, missing, created) {
    const noun = added === 1 ? 'track' : 'tracks';
    const lead = created ? `Created ${name} with ${added} ${noun}.` : `Added ${added} ${noun} to ${name}.`;
    const tail = missingMessage(missing);
    return tail ? `${lead} ${tail}` : lead;
  }

  function createPlaylistPill(id) {
    const pill = element('button');
    pill.className = 'chip computer-playlist-pill';
    pill.classList?.add?.('chip', 'computer-playlist-pill');
    pill.type = 'button';
    pill.setAttribute('data-playlist-id', id);
    if (pill.dataset) pill.dataset.playlistId = id;
    const mark = element('span', 'computer-lock-mark');
    mark.setAttribute('aria-hidden', 'true');
    pill.append(element('span', 'computer-playlist-name'), element('span', 'computer-playlist-count'), mark);
    pill.addEventListener('click', () => showPlaylist(id));
    bindDrop(pill, (event) => { void receiveDrop(event, id); });
    return pill;
  }

  function syncPlaylistPills() {
    const lists = computerSessionPlaylists();
    const addLabel = lists.length ? '+ Playlist' : '+ New playlist';
    if (addPlaylist.textContent !== addLabel) addPlaylist.textContent = addLabel;
    const signature = lists.map((playlist) => [
      playlist.id, playlist.name, playlist.items.length, playlist.locked ? 1 : 0,
      preferences.kind === 'playlist' && preferences.playlistId === playlist.id ? 1 : 0,
    ].join('\t')).join('\n');
    if (signature === pillSignature && playlistPills.children?.length === lists.length) return;
    pillSignature = signature;
    const existing = new Map([...playlistPills.children].map((pill) => [pill.getAttribute('data-playlist-id'), pill]));
    for (const [index, playlist] of lists.entries()) {
      const active = preferences.kind === 'playlist' && preferences.playlistId === playlist.id;
      const pill = existing.get(playlist.id) || createPlaylistPill(playlist.id);
      existing.delete(playlist.id);
      toggleClass(pill, 'is-active', active);
      toggleClass(pill, 'is-locked', Boolean(playlist.locked));
      pill.setAttribute('aria-pressed', String(active));
      const noun = playlist.items.length === 1 ? 'track' : 'tracks';
      pill.setAttribute('aria-label', `${playlist.name}, ${playlist.items.length} ${noun}${playlist.locked ? ', saved' : ''}`);
      pill.title = playlist.name;
      pill.dataset.playlistName = playlist.name;
      pill.dataset.playlistLocked = String(playlist.locked);
      const [name, tally, mark] = pill.children;
      name.textContent = playlist.name;
      tally.textContent = String(playlist.items.length);
      mark.hidden = !playlist.locked;
      const at = playlistPills.children[index];
      if (!at) playlistPills.append(pill);
      else if (at !== pill) playlistPills.insertBefore(pill, at);
    }
    for (const stale of existing.values()) stale.remove();
  }

  function computerDropAccepted(event) {
    return isInternalComputerDrag(event.dataTransfer)
      || Array.from(event.dataTransfer?.types || []).includes('Files') || event.dataTransfer?.files?.length > 0;
  }

  function bindDrop(node, handler, accepts = computerDropAccepted) {
    let depth = 0;
    const mark = (on) => toggleClass(node, 'is-drop-target', on);
    const reset = () => {
      depth = 0;
      mark(false);
      if (resetDropTarget === reset) resetDropTarget = null;
    };
    node.addEventListener('dragenter', (event) => {
      if (!accepts(event)) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      if (resetDropTarget !== reset) resetDropTarget?.();
      resetDropTarget = reset;
      depth += 1;
      mark(true);
    });
    node.addEventListener('dragover', (event) => {
      if (!accepts(event)) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    node.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) reset();
    });
    node.addEventListener('drop', (event) => {
      reset();
      handler(event);
    });
  }

  function playlistFileFrom(dataTransfer, playlistId) {
    const files = [...(dataTransfer?.files || [])];
    return files.find(file => isCueFileName(file?.name))
      || (playlistId && files.find(file => isM3uFileName(file?.name)));
  }

  async function readDroppedText(file) {
    const bytes = await file.arrayBuffer();
    if (/\.m3u8$/i.test(file.name)) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_error) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  function showDroppedPlaylist(playlist, skipped) {
    toast([addedMessage(playlist.name, playlist.items.length, [], true), skippedDropMessage(skipped)].filter(Boolean).join(' '));
    selection.clear();
    showPlaylist(playlist.id);
  }

  function addPayload(playlistId, payload) {
    const items = (payload?.items || []).filter((item) => item?.ref);
    if (!items.length) {
      toast('Nothing playable to add.');
      return;
    }
    if (!playlistId) {
      const created = createComputerSessionPlaylist({ name: payload.name, items });
      showDroppedPlaylist(created, payload.skipped);
      return;
    }
    const previousCount = computerSessionPlaylist(playlistId)?.items.length || 0;
    const playlist = addComputerSessionPlaylistItems(playlistId, items);
    if (playlist) {
      toast([addedMessage(playlist.name, playlist.items.length - previousCount, [], false),
        skippedDropMessage(payload.skipped)].filter(Boolean).join(' '));
      selection.clear();
    }
  }

  async function waitForCatalog() {
    try {
      await ensureComputerLibrary();
      if (getSnapshot().loaded) return true;
    } catch { /* Report the same failure as an unavailable snapshot. */ }
    if (!destroyed) toast('Could not load the Computer library. Try dropping the files again.');
    return false;
  }

  async function importPlaylist(playlistId, file) {
    const target = computerSessionPlaylist(playlistId);
    if (playlistId && !canImport(playlistId)) return;
    const cue = isCueFileName(file.name);
    if (!cue && !isM3uFileName(file.name)) {
      toast('Choose an .m3u, .m3u8, or .cue file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast(cue ? 'Cue sheet exceeds 8 MiB.' : 'Playlist exceeds 8 MiB.');
      return;
    }
    let text;
    try { text = await readDroppedText(file); }
    catch (_error) {
      toast(cue ? 'Could not read that cue sheet.' : 'Could not read that playlist.');
      return;
    }
    if (signal.aborted || destroyed) return;
    if (!getSnapshot().loaded && !await waitForCatalog()) return;
    if (signal.aborted || destroyed || (playlistId && (target !== computerSessionPlaylist(playlistId) || !canImport(playlistId)))) return;
    const sheet = cue ? parseCueSheet(text) : null;
    if (sheet && !sheet.tracks.length) {
      toast('This cue sheet has no audio tracks.');
      return;
    }
    const snapshot = getSnapshot();
    let matched;
    try {
      matched = cue ? matchCueTracks(sheet, snapshot.items, snapshot.folders)
        : matchComputerM3u(text, snapshot.items, snapshot.folders);
    } catch (error) {
      toast(error.message);
      return;
    }
    if (!matched.items.length) {
      toast(cue ? missingMessage(matched.missing) || 'Could not find the audio files named in that cue sheet.'
        : ['No local files matched your Computer library.', missingMessage(matched.missing),
          matched.skipped ? 'Use Library to import online streams.' : ''].filter(Boolean).join(' '));
      return;
    }
    const preferred = sheet?.title || file.name.replace(/\.(cue|m3u8?)$/i, '');
    if (!playlistId) {
      const created = createComputerSessionPlaylist({ name: preferred, items: matched.items });
      toast(addedMessage(created.name, created.items.length, matched.missing, true));
      selection.clear();
      showPlaylist(created.id);
      return;
    }
    const before = computerSessionPlaylist(playlistId);
    const previousCount = before?.items.length || 0;
    const wasEmpty = previousCount === 0;
    const automatic = /^Playlist [A-Z]+$/.test(before?.name || '');
    const playlist = addComputerSessionPlaylistItems(playlistId, matched.items);
    if (!playlist) return;
    if (wasEmpty && automatic && preferred && preferred !== playlist.name) {
      renameComputerSessionPlaylist(playlist.id, preferred);
    }
    const named = computerSessionPlaylist(playlist.id) || playlist;
    const message = addedMessage(named.name, named.items.length - previousCount, matched.missing, false);
    toast(matched.skipped ? message + ' Skipped ' + matched.skipped + ' online or invalid entries.' : message);
    selection.clear();
  }

  function canImport(playlistId) {
    const playlist = computerSessionPlaylist(playlistId);
    if (playlist?.locked) toast('Unlock ' + playlist.name + ' to import a playlist.');
    return Boolean(playlist && !playlist.locked);
  }

  function droppedPayload(event) {
    return readComputerDragPayload(event.dataTransfer) || droppedTracks.get(event);
  }

  async function receiveDrop(event, playlistId) {
    const payload = droppedPayload(event);
    const file = payload?.kind === 'tracks' ? null : playlistFileFrom(event.dataTransfer, playlistId);
    if (!file && payload?.kind !== 'tracks') {
      const files = event.dataTransfer?.files;
      if (pickPlaylistFile(files)) return;
      const media = mediaFiles(files);
      if (!media.length) return;
      event.preventDefault();
      event.stopPropagation();
      const resolve = captureComputerDrop(media);
      const skipped = files.length - media.length;
      const node = event.currentTarget;
      const target = computerSessionPlaylist(playlistId);
      if (!getSnapshot().loaded && !await waitForCatalog()) return;
      if (destroyed || signal.aborted || node?.isConnected === false
          || (playlistId && (!target || target !== computerSessionPlaylist(playlistId)))) return;
      addPayload(playlistId, { items: resolve(getSnapshot()).items, skipped });
      return;
    }
    clearComputerDragPayload();
    event.preventDefault?.();
    event.stopPropagation?.();
    if (file) {
      await importPlaylist(playlistId, file);
      return;
    }
    // A row dragged inside its own playlist is a reorder. Appending it would duplicate the track.
    if (payload?.source?.list === 'playlist' && payload.source.playlistId && payload.source.playlistId === playlistId) {
      reorderComputerSessionPlaylistItems(playlistId, payload.source.keys || [], computerSessionPlaylist(playlistId)?.items.length || 0);
      return;
    }
    addPayload(playlistId, payload);
  }

  async function receiveFavoritesDrop(event) {
    const payload = droppedPayload(event);
    const files = payload?.kind === 'tracks' ? [] : event.dataTransfer?.files;
    const media = pickPlaylistFile(files) ? [] : mediaFiles(files);
    if (payload?.kind !== 'tracks' && !media.length) return;
    const dropSequence = ++favoritesDropSequence;
    clearComputerDragPayload();
    event.preventDefault?.();
    event.stopPropagation?.();
    const node = event.currentTarget;
    const skippedCount = (files?.length || 0) - media.length;
    const resolve = media.length ? captureComputerDrop(media) : null;
    if (!getSnapshot().loaded && !await waitForCatalog()) return;
    if (destroyed || signal.aborted || node?.isConnected === false) return;
    const snapshot = getSnapshot();
    const byId = new Map((snapshot.items || []).map((entry) => [entry.id, entry]));
    const seen = new Set();
    const entries = [];
    const { refs, unmatched } = resolve ? resolve(snapshot)
      : { refs: (payload.items || []).map(item => item?.ref), unmatched: [] };
    for (const ref of refs) {
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      const entry = byId.get(ref);
      if (entry && !entry.error) entries.push(entry);
    }
    const skipped = skippedDropMessage(skippedCount);
    let sessionMessage = '';
    if (unmatched.length) {
      addPayload(null, { items: unmatched, skipped: skippedCount });
      sessionMessage = playlistStatus.textContent;
    }
    const report = message => {
      if (dropSequence === favoritesDropSequence) toast([message, sessionMessage || skipped].filter(Boolean).join(' '));
    };
    if (!entries.length) {
      if (!unmatched.length) toast('Nothing playable to add.');
      return;
    }
    const pending = withComputerStars(() => !destroyed && !signal.aborted
      && addFavorites(entries.map((entry) => makeComputerItem(entry))));
    const result = pending && typeof pending.then === 'function' ? await pending : pending;
    if (!result || result.failed) {
      report('Could not add to Favorites.');
      return;
    }
    if (result.added > 0) {
      const noun = result.added === 1 ? 'item' : 'items';
      report(`Added ${result.added} ${noun} to Favorites.`);
      return;
    }
    if (result.already > 0) {
      report('Already in Favorites.');
      return;
    }
    report('Nothing playable to add.');
  }

  function addToLatestPlaylist(payload) {
    if (!payload.items.length) return toast('Nothing playable to add.');
    const latest = computerSessionPlaylists().at(-1);
    if (latest) return addPayload(latest.id, payload);
    const created = createComputerSessionPlaylist({ name: payload.name, items: payload.items });
    toast(addedMessage(created.name, created.items.length, [], true));
    syncPlaylistPills();
  }

  function addSelectionToPlaylist() {
    const items = selection.items();
    if (!items.length) return;
    if (preferences.kind === 'playlist' && computerSessionPlaylist(preferences.playlistId)) {
      addPayload(preferences.playlistId, { items });
    } else {
      addToLatestPlaylist({ items });
    }
    selection.clear();
  }

  function finishDrag() {
    getScreen()?.hideDropLine?.();
    resetDropTarget?.();
    clearComputerDragPayload();
  }
  function captureDrop(event) {
    // A drop may remove its source or stop bubbling, so dragend is not a
    // reliable cleanup point. Keep the in-memory fallback for this event only.
    if (isInternalComputerDrag(event.dataTransfer)) {
      blockComputerDragOnField(event);
      const payload = peekComputerDragPayload();
      if (payload) droppedTracks.set(event, payload);
    }
    finishDrag();
  }
  function cancelDrag(event) {
    if (event.key === 'Escape') finishDrag();
  }
  function leaveDrag(event) {
    if (!event.relatedTarget) resetDropTarget?.();
  }
  function afterDrag(event) {
    if (event.buttons === 0 && (resetDropTarget || peekComputerDragPayload())) finishDrag();
  }
  win?.addEventListener?.('keydown', cancelDrag, { capture: true });
  doc.addEventListener?.('dragend', finishDrag, { capture: true });
  doc.addEventListener?.('dragleave', leaveDrag, { capture: true });
  doc.addEventListener?.('drop', captureDrop, { capture: true });
  doc.addEventListener?.('pointermove', afterDrag);
  win?.addEventListener?.('blur', finishDrag);

  function destroy() {
    destroyed = true;
    playlistWriter.onError = null;
    if (statusTimer != null) clearTimeout(statusTimer);
    win?.removeEventListener?.('keydown', cancelDrag, { capture: true });
    doc.removeEventListener?.('dragend', finishDrag, { capture: true });
    doc.removeEventListener?.('dragleave', leaveDrag, { capture: true });
    doc.removeEventListener?.('drop', captureDrop, { capture: true });
    doc.removeEventListener?.('pointermove', afterDrag);
    win?.removeEventListener?.('blur', finishDrag);
    finishDrag();
  }

  return {
    personal, favoritesChip, playlistStatus, toast, syncPlaylistPills, showDroppedPlaylist, addToLatestPlaylist,
    addSelectionToPlaylist, bindDrop, computerDropAccepted, importPlaylist, droppedPayload,
    receiveDrop, receiveFavoritesDrop, destroy,
  };
}
