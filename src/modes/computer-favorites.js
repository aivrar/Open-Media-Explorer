import { computerFileFormat, computerFileKind, computerItemId, fileName, isAudioSnippet, isAudiobook, searchEntries, videoTitle } from '../lib/computer-catalog.js';
import { arrangeComputerFavorites } from '../lib/computer-favorites-order.js';
import { isComputerShuffleScopeActive, reportOfflineComputerFolder } from '../lib/computer-play.js';
import { reorderKeyedList, computerSelection } from '../lib/computer-selection.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupCounts, favoriteGroupsSnapshot, UNCATEGORIZED } from '../lib/favorite-groups.js';
import { mountComputerTable, SONG_COLUMNS, syncSelectionRemoval } from './computer-table.js';
import { compareLocalFileStars, removeFavorites, subscribe } from '../lib/state.js';
import { closeCategoryMenu, toggleCategoryMenu } from './library/card-category.js';

function favoriteTitle(entry) {
  return entry.kind === 'video' ? videoTitle(entry) : (entry.title || fileName(entry));
}

function renderListsCell(cell, entry) {
  const doc = cell.ownerDocument;
  let btn = cell.firstElementChild;
  if (!btn || btn.tagName !== 'BUTTON') {
    btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn computer-row-lists';
    btn.tabIndex = -1;
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const target = btn.__favItem;
      if (target) toggleCategoryMenu(btn, null, target);
    });
    cell.replaceChildren(btn);
  }
  const favId = computerItemId(entry);
  const title = favoriteTitle(entry);
  const names = favoriteGroupsSnapshot().namesOf(favId);
  btn.__favItem = { id: favId, title };
  btn.textContent = names.length ? names.join(', ') : 'List\u2026';
  btn.title = names.length ? `Favorites lists: ${names.join(', ')}` : 'Add to a Favorites list';
  btn.setAttribute('aria-label', `Category for ${title}: ${names.join(', ') || 'none'}`);
}

const columns = [
  ...SONG_COLUMNS.filter(({ name }) => name !== 'Year' && name !== 'Format'),
  { name: 'Format', key: (entry) => [
    entry.missing ? entry.savedKind : computerFileKind(entry),
    entry.missing ? entry.savedFormat : computerFileFormat(entry),
  ].filter(Boolean).join(' \u00b7 ') },
  { name: 'Lists', render: renderListsCell },
  { name: 'Play', action: true },
];

const FAVORITES_LIST = 'computer-favorites';

function favoriteDragId(key) {
  const text = String(key || '');
  return text.startsWith('computer:') ? text : `computer:${text}`;
}

function typingTarget(target) {
  return target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
}

export function mountComputerFavorites(host, {
  play, onMissing, currentId, technical, windowOptions, empty, onEmptyFocus,
  onOffline = reportOfflineComputerFolder, onReorder, readPayload,
}) {
  const doc = host.ownerDocument;
  const actions = doc.createElement('div');
  actions.className = 'computer-album-actions';
  let playable = [];
  let visible = [];
  let directory;
  let items;
  let folders;
  let folderAvailability;
  let missingFiles;
  let stars;
  let revision;
  let ordered = [];
  let resolved = [];
  let lastQuery;
  let lastOrder;
  let selectedGroup = '';
  const missingEntries = new WeakMap();

  function button(text, action, primary = false) {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = primary ? 'btn btn-primary' : 'btn';
    node.textContent = text;
    node.addEventListener('click', action);
    actions.append(node);
    return node;
  }

  function currentScope() {
    if (!selectedGroup) return { kind: 'favorites', key: 'favorites', label: 'Favorites' };
    if (selectedGroup === UNCATEGORIZED) {
      return { kind: 'favorites', key: 'favorites:uncategorized', label: 'Favorites: Uncategorized' };
    }
    const group = favoriteGroupsSnapshot().groups.find((entry) => entry.id === selectedGroup);
    const name = group?.name || 'List';
    return { kind: 'favorites', key: `favorites:${selectedGroup}`, label: `Favorites: ${name}` };
  }

  const playAll = button('Play all', () => play(playable, 0, undefined, currentScope()), true);
  // Audiobooks always play in order, so Shuffle leaves them out.
  const shuffle = button('Shuffle', () => {
    const list = playable.filter((entry) => !isAudiobook(entry));
    if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, currentScope());
  });
  shuffle.classList.add('computer-shuffle-btn');
  function syncShuffle() {
    const scope = currentScope();
    const active = isComputerShuffleScopeActive(scope);
    if (active) shuffle.classList?.add?.('is-active');
    else shuffle.classList?.remove?.('is-active');
    shuffle.setAttribute('aria-pressed', String(active));
    shuffle.title = active ? `Shuffling ${scope.label.toLowerCase()}` : `Shuffle ${scope.label.toLowerCase()}`;
  }
  syncShuffle();
  const listFilter = doc.createElement('select');
  listFilter.className = 'computer-sort';
  listFilter.setAttribute('aria-label', 'Filter favorites by list');
  listFilter.hidden = true;
  listFilter.addEventListener('change', () => {
    selectedGroup = listFilter.value;
    applyFilter(true, null);
  });
  actions.append(listFilter);
  const removeSelected = button('', () => {
    const picked = computerSelection();
    if (picked?.owns(FAVORITES_LIST)) removeFavorites(picked.keys().map(favoriteDragId));
  });
  removeSelected.classList.add('computer-playlist-remove-selected');
  const syncRemoveSelected = () => syncSelectionRemoval(removeSelected, FAVORITES_LIST);
  const unwatchSelection = computerSelection()?.subscribe(syncRemoveSelected);
  syncRemoveSelected();
  host.append(actions);

  function favoriteIds() {
    return ordered.map((item) => item.id);
  }

  function visibleIds() {
    return visible.map((entry) => computerItemId(entry));
  }

  function moveFavoriteKeys(keys, toIndex) {
    const shown = visibleIds();
    const full = favoriteIds();
    const moving = Array.isArray(keys) ? keys.map(favoriteDragId) : [];
    if (!moving.length) return;
    const clamped = Math.max(0, Math.min(shown.length, Number.isInteger(toIndex) ? toIndex : shown.length));
    let fullTo;
    if (clamped >= shown.length) {
      const last = shown.length ? full.indexOf(shown[shown.length - 1]) : -1;
      fullTo = last < 0 ? full.length : last + 1;
    } else {
      const at = full.indexOf(shown[clamped]);
      fullTo = at < 0 ? full.length : at;
    }
    const { items: next, changed } = reorderKeyedList(full, (id) => id, moving, fullTo);
    if (changed) onReorder?.(next);
  }

  function favoritesSource(payload) {
    return payload?.source?.list === 'favorites';
  }

  const table = mountComputerTable(host, {
    columns, layout: 'songs', label: 'Favorites', currentId, technical, windowOptions, onOffline,
    selectionListId: FAVORITES_LIST,
    dragSource: () => ({
      list: 'favorites',
      keys: (items) => items.map((item) => favoriteDragId(item.key)),
    }),
    reorderDrop: {
      accepts: favoritesSource,
      read: (event) => readPayload?.(event),
      onDrop(payload, toIndex) {
        moveFavoriteKeys(payload?.source?.keys || [], toIndex);
      },
    },
    onPlay(_index, entry, options) {
      if (entry.missing) return onMissing();
      if (isAudioSnippet(entry)) return play([entry], 0);
      return play(playable, playable.indexOf(entry), options, currentScope());
    },
  });

  function onFavoriteKeydown(event) {
    if (typingTarget(event.target)) return;
    const inside = event.target === table.viewport || table.viewport.contains?.(event.target);
    if (!inside || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!delta) return;
    const picked = computerSelection();
    let keys = [];
    if (picked?.owns(FAVORITES_LIST) && picked.size()) keys = picked.keys();
    else {
      const focused = table.focusedRow?.();
      if (focused?.key != null) keys = [focused.key];
    }
    if (!keys.length) return;
    const shown = visibleIds();
    const moving = new Set(keys.map(favoriteDragId));
    const indexes = [];
    shown.forEach((id, index) => { if (moving.has(id)) indexes.push(index); });
    if (!indexes.length) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if (delta < 0 ? indexes[0] === 0 : indexes.at(-1) === shown.length - 1) return;
    const toIndex = delta < 0 ? indexes[0] - 1 : indexes[indexes.length - 1] + 2;
    moveFavoriteKeys([...moving], toIndex);
  }
  table.viewport.addEventListener('keydown', onFavoriteKeydown);

  function syncListFilter() {
    const groups = favoriteGroupsSnapshot();
    const { counts, none } = favoriteGroupCounts(ordered);
    const activeGroups = groups.groups.filter((group) => (counts.get(group.id) || 0) > 0);
    const show = activeGroups.length > 0;
    listFilter.hidden = !show;
    if (!show) {
      selectedGroup = '';
      return;
    }
    if (selectedGroup && selectedGroup !== UNCATEGORIZED && !activeGroups.some((group) => group.id === selectedGroup)) {
      selectedGroup = '';
    }
    if (selectedGroup === UNCATEGORIZED && none === 0) selectedGroup = '';
    const options = [
      { value: '', label: `All lists (${ordered.length})` },
      ...activeGroups.map((group) => ({ value: group.id, label: `\u2605 ${group.name} (${counts.get(group.id) || 0})` })),
      ...(none > 0 ? [{ value: UNCATEGORIZED, label: `Uncategorized (${none})` }] : []),
    ];
    listFilter.replaceChildren(...options.map(({ value, label }) => {
      const opt = doc.createElement('option');
      opt.value = value;
      opt.textContent = label;
      return opt;
    }));
    listFilter.value = selectedGroup;
  }

  function entryFor(item) {
    const { id, artist, album, duration, format, kind } = item._extra.computer;
    const entry = directory.get(id);
    const available = entry?.folder ? folderAvailability.get(entry.folder) : true;
    const offline = available === false;
    if (entry && !missingFiles?.has(id) && available === true) return entry;
    const cached = missingEntries.get(item);
    if (cached && cached.revision === item.__revision && cached.indexEntry === entry && cached.entry.offline === offline) return cached.entry;
    const fallback = {
      id,
      title: entry ? favoriteTitle(entry) : item.title,
      artist: entry?.artist || artist,
      album: entry?.album || album,
      duration: entry ? entry.duration : duration,
      missing: true,
      offline,
      duration_estimated: entry?.duration_estimated,
      savedFormat: entry ? computerFileFormat(entry) : format,
      savedKind: (entry && computerFileKind(entry)) || kind || (item.type === 'video' ? 'Video' : ''),
    };
    missingEntries.set(item, { revision: item.__revision, indexEntry: entry, entry: fallback });
    return fallback;
  }

  function filterByGroup(entries) {
    if (!selectedGroup) return entries;
    const groups = favoriteGroupsSnapshot();
    if (selectedGroup === UNCATEGORIZED) {
      return entries.filter((entry) => groups.groupsOf(computerItemId(entry)).length === 0);
    }
    return entries.filter((entry) => groups.inGroup(computerItemId(entry), selectedGroup));
  }

  function applyFilter(resetScroll, saved, forceTable = false) {
    syncListFilter();
    const next = searchEntries(filterByGroup(resolved), lastQuery || '');
    if (forceTable || next.length !== visible.length || next.some((entry, index) => entry !== visible[index])) {
      const lostLastRow = !next.length && table.viewport.contains(doc.activeElement);
      visible = next;
      playable = visible.filter((entry) => !entry.missing && !isAudioSnippet(entry));
      table.update(visible, undefined, resetScroll ? 0 : saved?.top,
        saved && (saved.key != null || saved.anchorKey != null) ? saved : null, [], true);
      if (lostLastRow) onEmptyFocus?.();
    }
    actions.hidden = !ordered.length;
    playAll.disabled = !playable.length;
    shuffle.disabled = !playable.some((entry) => !isAudiobook(entry));
    syncShuffle();
    table.viewport.hidden = !visible.length;
    api.empty = visible.length ? '' : (selectedGroup ? 'No starred files in this list.' : empty('favorites'));
  }

  const unsubGroups = subscribe(FAVORITE_GROUPS_EVENT, () => {
    if (!ordered.length) return;
    applyFilter(false, null, true);
  });

  const api = {
    ...table,
    syncShuffle,
    update(favorites, snapshot, query, resetScroll, saved, order) {
      const orderChanged = order !== lastOrder;
      const changed = stars !== favorites || orderChanged || revision !== snapshot.revision || items !== snapshot.items
        || folders !== snapshot.folders || missingFiles !== snapshot.missingFiles;
      if (items !== snapshot.items) {
        items = snapshot.items;
        directory = new Map(items.map((entry) => [entry.id, entry]));
      }
      if (folders !== snapshot.folders) {
        folders = snapshot.folders;
        folderAvailability = new Map(folders.map((folder) => [folder.id, folder.available !== false]));
      }
      if (stars !== favorites || orderChanged) {
        stars = favorites;
        lastOrder = order;
        ordered = arrangeComputerFavorites(favorites, order, (item) => item.id, compareLocalFileStars);
      }
      if (changed) {
        revision = snapshot.revision;
        missingFiles = snapshot.missingFiles;
        resolved = ordered.map(entryFor);
      }
      if (!changed && lastQuery === query) return;
      lastQuery = query;
      applyFilter(resetScroll, saved, changed);
    },
    destroy() {
      table.viewport.removeEventListener('keydown', onFavoriteKeydown);
      closeCategoryMenu({ restoreFocus: false });
      unwatchSelection?.();
      unsubGroups();
      table.destroy();
      actions.remove();
    },
  };
  return api;
}
