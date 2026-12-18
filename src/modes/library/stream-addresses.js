import { cleanStreamAddress, MAX_BACKUP_STREAMS, numberedStationAddresses, stationStreamAddresses, stationStreamNotes } from '../../lib/station-stream-addresses.js';
import { canEditStationStreams, saveStationStreams } from '../../lib/station-stream-edit.js';
import { getPlaylists, loadPlaylists, playlistForStream, playlistStreamKey, playlistsLoaded } from '../../lib/playlists.js';
import { isContentAllowed } from '../../lib/content-rating.js';
import { getState, savePlaceholderUrl, subscribe } from '../../lib/state.js';
import { safeExternalUrl } from '../../lib/item-model.js';
import { MEDIA_ADVANCING_EVENT } from '../../lib/play-clock.js';
import { lastPlayedStationAddress, onPlayedStreamChange } from '../../lib/played-streams.js';
import { playingStationAddress, playItem, streamFailoverStatus } from '../../lib/player.js';
import { el } from './utils.js';

const FORM_ID = 'library-detail-stream-addresses';
const MAIN_ID = 'library-detail-main-stream-address';
const ADDRESS_STATES = { trying: 'Trying...', playing: 'Playing', failed: 'Failed' };
const DUPLICATE_MESSAGE = 'Use a different address for each stream.';

function button(text, onClick, attrs = {}) {
  return el('button', { className: 'btn', text, attrs: { type: 'button', ...attrs }, on: { click: onClick } });
}

function addressInput(attrs) {
  return el('input', {
    className: 'detail-rename-input',
    attrs: { type: 'text', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', maxlength: '4096', ...attrs },
  });
}

export function createStreamAddressEditor(item, { save = saveStationStreams, play = playItem, onSaved = () => {} } = {}) {
  const summary = el('span', { className: 'detail-stream-progress', attrs: { role: 'status' } });
  let progress = streamFailoverStatus();
  const main = addressInput({ id: MAIN_ID });
  const list = el('div', { className: 'detail-backup-streams', attrs: { role: 'group', 'aria-label': 'Backup addresses' } });
  const message = el('p', { className: 'detail-rename-message', attrs: { role: 'alert' } });
  const saveButton = el('button', { className: 'btn btn-primary', text: 'Save', attrs: { type: 'submit' } });
  const restore = button('Restore original', () => {
    const original = item.stream_url || '';
    const key = addressKey(original);
    const backup = key && inputs.find((input) => addressKey(input.value) === key);
    if (backup && addressKey(main.value) !== key) {
      const index = inputs.indexOf(backup);
      if (main.value.trim()) {
        backup.value = main.value;
        [notes[index], mainNote] = [mainNote, notes[index]];
      } else renderBackups(readBackups().filter((_, row) => row !== index));
    }
    main.value = original;
    syncDraft();
    main.focus();
  });
  const form = el('form', { className: 'detail-rename', attrs: { id: FORM_ID, 'aria-label': 'Stream addresses' } });
  let disposed = false;
  let busy = null;
  let matcher = null;
  let inputs = [];
  let playButtons = [];
  let backupStatuses = [];
  let notes = [];
  let badges = [];
  const chosenSources = new Map();
  let mainNote = '';
  const mainStatus = el('span', { className: 'detail-address-status' });
  mainStatus.hidden = true;
  const removeMain = button('Remove', () => {
    const next = readBackups();
    const promoteIndex = next.findIndex((row) => row.url.trim());
    if (promoteIndex >= 0) {
      const [promoted] = next.splice(promoteIndex, 1);
      main.value = promoted.url;
      mainNote = promoted.note || '';
      renderBackups(next);
    } else {
      main.value = '';
      mainNote = '';
      syncDraft();
    }
    if (item.stream_url) restore.hidden = false;
    main.focus();
  }, { 'aria-label': 'Remove main address', title: 'Remove primary stream address' });

  function canonicalAddress(value) {
    const cleaned = cleanStreamAddress(value);
    return safeExternalUrl(cleaned || value);
  }

  function addressKey(value) {
    return playlistStreamKey(canonicalAddress(value));
  }

  function hasDuplicateAddresses() {
    const seen = new Map();
    const duplicates = new Set();
    for (const input of [main, ...inputs]) {
      const key = addressKey(input.value);
      if (!key) continue;
      if (seen.has(key)) duplicates.add(input);
      else seen.set(key, input);
    }
    for (const input of [main, ...inputs]) {
      const duplicate = duplicates.has(input);
      input.classList?.toggle?.('is-duplicate', duplicate);
      if (duplicate) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute?.('aria-invalid');
    }
    return duplicates.size > 0;
  }

  function syncAddressStatus() {
    const live = progress?.itemId === item.id ? progress : null;
    const candidate = live && (live.index === 1 ? 'Main stream' : 'Stream ' + live.index + ' of ' + live.total);
    summary.hidden = !live && !stationStreamAddresses(item).ordered;
    const line = live ? candidate + ' - ' + ADDRESS_STATES[live.state] : '';
    if (summary.textContent !== line) summary.textContent = line;
    if (form.hidden) return;
    const playing = playingStationAddress(item);
    const index = playing ?? lastPlayedStationAddress(item);
    const url = index === null ? '' : numberedStationAddresses(item)[index];
    let marked = false;
    for (const [row, input] of [main, ...inputs].entries()) {
      const status = row === 0 ? mainStatus : backupStatuses[row - 1];
      if (row) {
        const badge = badges[row - 1];
        const source = chosenSources.get(addressKey(input.value)) || playlistForStream(input.value);
        badge.textContent = source;
        badge.hidden = !source;
        playButtons[row - 1].disabled = Boolean(busy) || !canonicalAddress(input.value);
      }
      const address = safeExternalUrl(input.value);
      const match = !marked && Boolean(url) && address === url;
      const state = live && (live.url === address ? live.state : live.failedUrls.includes(address) && 'failed');
      const label = ADDRESS_STATES[state];
      status.textContent = label || (!live && match ? (playing === null ? 'Last used' : 'Playing now') : '');
      status.hidden = !status.textContent;
      status.classList.toggle('is-playing', state === 'playing' || (!live && match && playing !== null));
      status.classList.toggle('is-failed', state === 'failed');
      if (match) marked = true;
    }
    removeMain.disabled = Boolean(busy) || (!main.value.trim() && !inputs.some((input) => input.value.trim()));
    const duplicate = hasDuplicateAddresses();
    if (duplicate) {
      message.textContent = DUPLICATE_MESSAGE;
      message.hidden = false;
      saveButton.disabled = true;
    } else {
      if (message.textContent === DUPLICATE_MESSAGE) {
        message.textContent = '';
        message.hidden = true;
      }
      saveButton.disabled = Boolean(busy);
    }
  }

  function usedStreams() {
    return new Set([main, ...inputs].map(input => addressKey(input.value)));
  }

  function closeMatcher() {
    if (!matcher) return;
    matcher.destroy();
    matcher = null;
    panel.hidden = true;
    panel.replaceChildren();
    find.setAttribute('aria-expanded', 'false');
  }

  function openMatcher() {
    if (matcher || find.disabled) return;
    matcher = createPlaylistStreamMatcher(item, item.originalTitle || item.title, useBackups, {
      usedStreams, availableSlots, addressKey, isBusy: () => Boolean(busy),
    });
    panel.appendChild(matcher.node);
    panel.hidden = false;
    find.setAttribute('aria-expanded', 'true');
  }

  function availableSlots() {
    return MAX_BACKUP_STREAMS - inputs.filter(input => input.value.trim()).length;
  }

  function useBackups(choices) {
    if (busy || !matcher) return;
    const rows = readBackups();
    const used = usedStreams();
    let last = -1;
    for (const { url, channel } of choices) {
      const key = addressKey(url);
      if (used.has(key)) continue;
      const blank = rows.findIndex(row => !row.url.trim());
      if (blank < 0 && rows.length >= MAX_BACKUP_STREAMS) break;
      last = blank < 0 ? rows.length : blank;
      rows[last] = { url };
      used.add(key);
      chosenSources.set(key, channel._extra.playlistName);
    }
    if (last < 0) return;
    renderBackups(rows);
    (matcher?.search || inputs[last]).focus();
  }

  // Playback updates also refresh address badges, but never need a playlist search.
  function syncDraft() {
    syncAddressStatus();
    const atLimit = inputs.length >= MAX_BACKUP_STREAMS;
    const full = atLimit && inputs.every(input => input.value.trim());
    add.disabled = Boolean(busy) || atLimit;
    find.disabled = Boolean(busy) || full;
    limit.hidden = !full;
    if (full && matcher) closeMatcher();
    else matcher?.update();
  }

  function close(focus = true) {
    if (busy) {
      busy.abort();
      unlockSave();
    }
    closeMatcher();
    chosenSources.clear();
    form.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (focus) toggle.focus();
  }

  function unlockSave() {
    busy = null;
    fields.disabled = restore.disabled = false;
  }

  function readBackups() {
    return inputs.map((input, index) => ({ url: input.value, note: notes[index] || '' }));
  }

  function renderBackups(values) {
    list.replaceChildren();
    playButtons = [];
    backupStatuses = [];
    notes = [];
    badges = [];
    inputs = values.map(({ url, note }, index) => {
      const number = index + 1;
      const input = addressInput({ 'aria-label': `Backup address ${number}` });
      input.value = url;
      notes.push(note || '');
      const badge = el('span', { className: 'detail-stream-source' });
      badges.push(badge);
      const playBackup = button('Play', () => {
        const directStreamUrl = canonicalAddress(input.value);
        if (!directStreamUrl || busy) return;
        Promise.resolve(play(item, { directStreamUrl })).catch((error) => {
          console.warn('play failed:', error);
        });
      }, { 'aria-label': `Play backup ${number}`, title: 'Play this backup stream directly' });
      playBackup.disabled = Boolean(busy) || !canonicalAddress(url);
      playButtons.push(playBackup);
      const move = (offset) => {
        const next = readBackups();
        const target = index + offset;
        [next[index], next[target]] = [next[target], next[index]];
        renderBackups(next);
        inputs[target].focus();
      };
      const upLabel = index === 0 ? 'Make this the main address' : `Move backup ${number} up`;
      const up = button('\u2191', () => {
        if (index > 0) {
          move(-1);
          return;
        }
        [main.value, input.value] = [input.value, main.value];
        [mainNote, notes[index]] = [notes[index], mainNote];
        if (item.stream_url) restore.hidden = false;
        syncDraft();
        main.focus();
      }, { 'aria-label': upLabel, title: index === 0 ? upLabel : 'Move up' });
      const down = button('\u2193', () => move(1), { 'aria-label': `Move backup ${number} down`, title: 'Move down' });
      const remove = button('Remove', () => {
        const next = readBackups();
        next.splice(index, 1);
        renderBackups(next);
        (inputs[index] || inputs[index - 1] || add).focus();
      }, { 'aria-label': `Remove backup ${number}`, title: 'Remove backup' });
      down.disabled = number === values.length;
      const controls = el('div', { className: 'detail-backup-controls' }, playBackup, up, down, remove);
      const status = el('span', { className: 'detail-address-status' });
      status.hidden = true;
      backupStatuses.push(status);
      list.appendChild(el('div', { className: 'detail-rename-row' }, input, controls, status, badge));
      return input;
    });
    syncDraft();
  }

  const add = button('Add backup', () => {
    if (busy || inputs.length >= MAX_BACKUP_STREAMS) return;
    renderBackups([...readBackups(), { url: '' }]);
    openMatcher();
    inputs.at(-1).focus();
  });
  const panel = el('div', { attrs: { id: FORM_ID + '-matcher' } });
  panel.hidden = true;
  const find = button('Find in playlists', () => {
    if (find.disabled) return;
    if (matcher) {
      closeMatcher();
      find.focus();
      return;
    }
    openMatcher();
    matcher.search.focus();
  }, { 'aria-expanded': 'false', 'aria-controls': FORM_ID + '-matcher' });
  const limit = el('p', { className: 'detail-backup-limit', attrs: { role: 'status' },
    text: `Limit of ${MAX_BACKUP_STREAMS} backups reached. Clear or remove an address to choose another.` });
  const toggle = button('Stream address...', () => {
    if (disposed || toggle.hidden) return;
    if (!form.hidden) { close(); return; }
    const { main: savedMain, backups } = stationStreamAddresses(item);
    main.value = savedMain || item.stream_url || '';
    restore.hidden = !savedMain;
    const savedNotes = stationStreamNotes(item);
    mainNote = '';
    renderBackups(backups.map(url => ({ url, note: savedNotes?.[url] })));
    void loadPlaylists().catch(() => {});
    message.hidden = true;
    form.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    syncAddressStatus();
    main.focus();
  }, { 'aria-expanded': 'false', 'aria-controls': FORM_ID });
  form.hidden = true;
  const mainControls = el('div', { className: 'detail-backup-controls' }, removeMain);
  const fields = el('fieldset', { className: 'detail-stream-fields' },
    el('label', { className: 'detail-rename-label', text: 'Main address', attrs: { for: MAIN_ID } }),
    el('div', { className: 'detail-rename-row' }, main, mainControls, mainStatus),
    el('span', { className: 'detail-rename-label', text: 'Backup addresses' }), list,
    el('div', { className: 'detail-rename-row' }, add, find), limit, panel);
  form.appendChild(fields);
  form.appendChild(message);
  const cancel = button('Cancel', () => close());
  form.appendChild(el('div', { className: 'detail-rename-row' }, saveButton, cancel, restore));
  form.addEventListener('input', event => {
    if (event.target !== matcher?.search && event.target.getAttribute?.('type') !== 'checkbox') syncDraft();
  });
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || form.hidden) return;
    if (hasDuplicateAddresses()) {
      message.textContent = DUPLICATE_MESSAGE;
      message.hidden = false;
      saveButton.disabled = true;
      return;
    }
    const controller = new AbortController();
    busy = controller;
    add.disabled = find.disabled = true;
    fields.disabled = saveButton.disabled = restore.disabled = removeMain.disabled = true;
    for (const playBackup of playButtons) playBackup.disabled = true;
    matcher?.syncSelection();
    message.hidden = true;
    cancel.focus();
    let changed;
    try {
      const rows = readBackups().filter(row => row.url.trim());
      const backups = rows.map(row => row.url);
      const notes = Object.fromEntries(rows.filter(row => row.note.trim()).map(row => [row.url.trim(), row.note]));
      const includeNotes = Object.keys(notes).length || stationStreamNotes(item);
      changed = await save(item, { main: main.value, backups, ...(includeNotes && { notes }) }, { signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) return;
      message.textContent = error.message || 'Could not save the stream addresses.';
      message.hidden = false;
      unlockSave();
      syncDraft();
      if (document.activeElement === cancel) saveButton.focus();
      return;
    }
    if (controller.signal.aborted) return;
    unlockSave();
    close();
    if (changed) onSaved();
  });
  const update = () => {
    toggle.hidden = !canEditStationStreams(item);
    if (toggle.hidden && !form.hidden) close(false);
  };
  const stops = [
    subscribe('favorites-change', update), subscribe('playlists-change', () => {
      chosenSources.clear();
      update();
      syncAddressStatus();
    }),
    subscribe('stream-failover-status', status => { progress = status; syncAddressStatus(); }),
    subscribe(MEDIA_ADVANCING_EVENT, syncAddressStatus), subscribe('current-item', syncAddressStatus),
    subscribe('station-streams-change', syncAddressStatus), onPlayedStreamChange(syncAddressStatus),
  ];
  update();
  syncAddressStatus();
  return {
    summary,
    button: toggle,
    form,
    destroy() {
      disposed = true;
      close(false);
      for (const stop of stops) stop();
    },
  };
}

function channelWords(title) {
  const words = title.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
  const core = words.filter(word => !/^(tv|hd|uhd|sd|fhd|[48]k|\d{3,4}[pi])$/.test(word));
  return core.length ? core : words;
}

// Playlist refresh replaces channel objects. Reuse their normalized titles while typing.
const channelTitles = new WeakMap();
const BACKUP_MATCH_LIMIT = 20;

export function playlistMatches(query, type, excluded, limit = 6) {
  const terms = channelWords(query);
  const phrase = terms.join(' ');
  const matches = [];
  const { settings } = getState();
  for (const { items } of getPlaylists()) {
    for (const channel of items) {
      if (!isContentAllowed(channel, settings)) continue;
      let title = channelTitles.get(channel);
      if (!title) {
        const words = channelWords(channel.title);
        title = { words, phrase: words.join(' ') };
        channelTitles.set(channel, title);
      }
      if (!terms.every(term => title.words.some(word => word.startsWith(term)))) continue;
      const score = (title.phrase === phrase ? 4 : 0) + (channel.type === type ? 2 : 0)
        + (terms.every(term => title.words.includes(term)) ? 1 : 0);
      const index = matches.findIndex(match => match.score < score);
      if (index < 0 && matches.length === limit) continue;
      const url = cleanStreamAddress(stationStreamAddresses(channel).main || channel.stream_url);
      if (!url) continue;
      const key = playlistStreamKey(url);
      if (excluded?.has(key)) continue;
      const duplicate = matches.findIndex(match => match.key === key);
      if (duplicate >= 0 && matches[duplicate].score >= score) continue;
      matches.splice(index < 0 ? matches.length : index, 0, { channel, url, score, key });
      if (duplicate >= 0) matches.splice(duplicate + 1, 1);
      if (matches.length > limit) matches.pop();
    }
  }
  return matches.map(({ channel, url, score }) => ({ channel, url, score }));
}

function createPlaylistStreamMatcher(item, query, choose, backup) {
  const search = el('input', {
    className: 'detail-rename-input',
    attrs: { type: 'search', 'aria-label': 'Find in your playlists', autocomplete: 'off', maxlength: '300' },
  });
  search.value = query;
  const results = el('div', { className: 'url-matches' });
  const status = el('p', { className: 'url-matches', attrs: { role: 'status' } });
  const node = el('div', { className: 'detail-playlist-matcher' },
    el('label', {}, el('strong', { text: 'Find in your playlists' }), search), status);
  const lifetime = new AbortController();

  const selected = new Map();
  const checkboxes = new Map();
  const counter = el('span', { attrs: { role: 'status' } });
  const addSelected = button('Add selected (0)', () => {
    if (!lifetime.signal.aborted && !backup.isBusy() && selected.size) choose([...selected.values()]);
  });
  const clear = button('Clear', () => {
    if (lifetime.signal.aborted || backup.isBusy()) return;
    selected.clear();
    syncSelection();
    search.focus();
  });
  if (backup) {
    addSelected.classList.add('btn-primary');
    node.appendChild(el('div', { className: 'url-selection' }, counter, addSelected, clear));
    syncSelection();
  }
  node.appendChild(results);

  function syncSelection() {
    const slots = backup.availableSlots();
    const count = selected.size;
    const busy = backup.isBusy();
    counter.textContent = `${count} of ${slots} ${slots === 1 ? 'slot' : 'slots'} selected`;
    addSelected.textContent = `Add selected (${count})`;
    addSelected.disabled = clear.disabled = busy || count === 0;
    for (const [key, input] of checkboxes) {
      input.checked = selected.has(key);
      input.disabled = busy || (!input.checked && count >= slots);
    }
    for (const row of results.children) {
      row.children[1].disabled = busy;
    }
  }

  function update({ refreshChoices = false } = {}) {
    if (lifetime.signal.aborted || !playlistsLoaded()) return;
    const moveFocus = results.contains?.(document.activeElement);
    const used = backup?.usedStreams();
    if (backup) {
      const settings = getState().settings;
      if (refreshChoices && selected.size) {
        // Re-resolve the checked URLs against the new playlist objects, even
        // when none of them match the current search.
        const current = new Map();
        for (const { items } of getPlaylists()) {
          for (const channel of items) {
            if (!isContentAllowed(channel, settings)) continue;
            const url = cleanStreamAddress(stationStreamAddresses(channel).main || channel.stream_url);
            const key = backup.addressKey(url);
            const previous = selected.get(key);
            if (!previous) continue;
            const samePlaylist = channel._extra.playlistId === previous.channel._extra.playlistId;
            if (samePlaylist || !current.has(key)) current.set(key, { url, channel });
          }
        }
        for (const key of selected.keys()) {
          if (current.has(key)) selected.set(key, current.get(key));
          else selected.delete(key);
        }
      }
      const slots = backup.availableSlots();
      let kept = 0;
      for (const [key, choice] of selected) {
        if (used.has(key) || !isContentAllowed(choice.channel, settings) || kept >= slots) selected.delete(key);
        else kept++;
      }
      checkboxes.clear();
    }
    const matches = playlistMatches(search.value, item.type, used, backup ? BACKUP_MATCH_LIMIT : undefined);
    const rows = matches.map(({ channel, url }) => {
      const name = channel._extra.playlistName;
      const label = channel.title + ' from ' + name;
      const action = button('Use URL', () => {
        if (lifetime.signal.aborted || !results.contains(action)) return;
        if (backup) {
          if (!backup.isBusy()) choose([{ url, channel }]);
        }
        else choose(url);
      }, { 'aria-label': 'Use URL for ' + label });
      const info = el('span', {}, el('strong', { text: channel.title }),
        el('span', { className: 'url-match-type', text: channel.type }),
        el('span', { className: 'url-match-source', text: name }));
      if (!backup) return el('div', { className: 'url-match' }, el('div', {}, info), action);
      const key = backup.addressKey(url);
      const input = el('input', { attrs: { type: 'checkbox', 'aria-label': 'Select ' + label } });
      checkboxes.set(key, input);
      input.addEventListener('change', () => {
        if (lifetime.signal.aborted || checkboxes.get(key) !== input) return;
        if (!backup.isBusy()) {
          if (!input.checked) selected.delete(key);
          else if (!selected.has(key) && selected.size < backup.availableSlots()) selected.set(key, { url, channel });
        }
        syncSelection();
      });
      return el('div', { className: 'url-match' }, el('label', {}, input, info), action);
    });
    results.replaceChildren(...rows);
    if (backup) syncSelection();
    status.textContent = !rows.length ? 'No matching channels. Try a different title or paste a URL above.'
      : `Showing ${rows.length} ${rows.length === 1 ? 'match' : 'matches'}.`;
    if (moveFocus) search.focus();
  }

  search.addEventListener('input', update, { signal: lifetime.signal });
  search.addEventListener('keydown', event => {
    // Enter in the search field must not submit the surrounding address form.
    if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
  }, { signal: lifetime.signal });
  const stops = ['playlists-change', 'content-policy-change', 'content-rating-change']
    .map(event => subscribe(event, () => update({ refreshChoices: true })));
  if (playlistsLoaded()) update();
  else {
    status.textContent = 'Loading playlists...';
    loadPlaylists().catch(() => {
      if (!lifetime.signal.aborted && node.isConnected) status.textContent = 'Could not load playlists. Paste a URL above.';
    });
  }
  return { node, search, update, syncSelection, destroy() {
    lifetime.abort();
    for (const stop of stops) stop();
    selected.clear();
    checkboxes.clear();
  } };
}

export function createPlaceholderPrompt(item, onSaved, { libraryRoot, openerEvent } = {}) {
  const input = addressInput({ id: 'placeholder-stream-url', name: 'streamUrl', placeholder: 'https://...',
    'aria-label': 'Stream URL', 'aria-describedby': 'placeholder-url-error' });
  const error = el('p', { className: 'detail-rename-message', attrs: { id: 'placeholder-url-error', role: 'alert' } });
  const matcher = createPlaylistStreamMatcher(item, item.originalTitle || item.title, save);
  const lifetime = new AbortController();
  const node = el('section', { className: 'detail-needs-url' },
    el('h3', { text: 'Stream URL needed' }),
    el('p', { text: 'Add your own stream URL to play this channel, or pick a match from your playlists below.' }),
    el('label', { text: 'Stream URL', attrs: { for: 'placeholder-stream-url' } }),
    el('form', { className: 'detail-rename-row', on: { submit(event) {
      event.preventDefault();
      save(input.value);
    } } }, input, el('button', { className: 'btn btn-primary', text: 'Save URL', attrs: { type: 'submit' } })),
    error, matcher.node);

  if (libraryRoot && openerEvent?.detail === 1) {
    // Opening details may cover the card or move the grid. Keep the second
    // press of that double click from activating the control now under it.
    const { clientX, clientY } = openerEvent;
    const guard = event => {
      if (event.detail < 2 || Math.abs(event.clientX - clientX) > 4 || Math.abs(event.clientY - clientY) > 4) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      input.focus();
    };
    const options = { capture: true, once: true, signal: lifetime.signal };
    libraryRoot.addEventListener('mousedown', guard, options);
    libraryRoot.addEventListener('click', guard, options);
  }

  function save(url) {
    if (lifetime.signal.aborted || !node.isConnected) return;
    let saved;
    try {
      saved = savePlaceholderUrl(item.id, url);
    } catch (problem) {
      error.textContent = problem.message;
      if (!cleanStreamAddress(url)) input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    onSaved(saved);
  }

  input.addEventListener('input', () => {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  });
  return { node, input, destroy() { lifetime.abort(); matcher.destroy(); } };
}
