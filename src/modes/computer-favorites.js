import { computerFileFormat, computerFileKind, computerItemId, fileName, isAudioSnippet, isAudiobook, searchEntries, videoTitle } from '../lib/computer-catalog.js';
import { arrangeComputerFavorites } from '../lib/computer-favorites-order.js';
import { isComputerShuffleScopeActive, reportOfflineComputerFolder } from '../lib/computer-play.js';
import { reorderKeyedList, computerSelection, isInternalComputerDrag } from '../lib/computer-selection.js';
import { carriesFiles } from '../lib/playlist-drop.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupCounts, favoriteGroupsSnapshot, UNCATEGORIZED } from '../lib/favorite-groups.js';
import { computerTableSort, handleListKeydown, mountComputerTable, SONG_COLUMNS, syncSelectionRemoval } from './computer-table.js';
import { isThumbnailFileView, mountComputerFileGrid } from './computer-file-grid.js';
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
  { name: 'Lists', key: (entry) => favoriteGroupsSnapshot().namesOf(computerItemId(entry)).join(', '), render: renderListsCell },
  { name: 'Play', action: true },
];

const FAVORITES_LIST = 'computer-favorites';

function favoriteDragId(key) {
  const text = String(key || '');
  return text.startsWith('computer:') ? text : `computer:${text}`;
}

export function mountComputerFavorites(host, {
  play, onMissing, onNavigate, currentId, technical, loadImage, windowOptions, empty, onEmptyFocus, selectionBar,
  onOffline = reportOfflineComputerFolder, onReorder, readPayload, onDrop, fileView = 'list', saved,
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
  let lastFilter;
  let lastOrder;
  let lastTechnical;
  let selectedGroup = saved?.group || '';
  const missingEntries = new WeakMap();

  function button(text, action, primary = false, parent = actions) {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = primary ? 'btn btn-primary' : 'btn';
    node.textContent = text;
    node.addEventListener('click', action);
    parent.append(node);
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

  const playAll = button('Play all', () => play(playable, 0, undefined, currentScope(), playAll), true);
  // Audiobooks always play in order, so Shuffle leaves them out.
  const shuffle = button('Shuffle', () => {
    const list = playable.filter((entry) => !isAudiobook(entry));
    if (list.length) play(list, Math.floor(Math.random() * list.length), { shuffle: true }, currentScope(), shuffle);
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
  function removeSelection() {
    const picked = computerSelection();
    if (picked?.owns(FAVORITES_LIST)) removeFavorites(picked.keys().map(favoriteDragId));
  }
  const removeSelected = button('', removeSelection, false, selectionBar);
  removeSelected.title = 'Remove highlighted items from Favorites (Delete or Backspace)';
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

  // The list and grid own reordering. Only claim external files on the shared results host.
  function externalDrop(event) {
    if (isInternalComputerDrag(event.dataTransfer) || readPayload?.(event)?.kind === 'tracks') return;
    if (!carriesFiles(event.dataTransfer) && !event.dataTransfer?.files?.length) return;
    if (event.type === 'drop') {
      onDrop(event);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }
  if (onDrop) {
    host.setAttribute('data-favorites-drop', 'true');
    host.addEventListener('dragover', externalDrop);
    host.addEventListener('drop', externalDrop);
  }

  const sort = computerTableSort(columns, () => applyFilter(false, null, true), saved?.sort, { custom: true });
  const useThumbnails = isThumbnailFileView(fileView);

  const favoriteReorderDrop = {
    accepts: (payload) => !sort.choice && favoritesSource(payload),
    read: (event) => readPayload?.(event),
    onDrop(payload, toIndex) {
      if (!sort.choice) moveFavoriteKeys(payload?.source?.keys || [], toIndex);
    },
  };
  const favoriteDragSource = () => ({
    list: 'favorites',
    keys: (items) => items.map((item) => favoriteDragId(item.key)),
  });

  const table = useThumbnails
    ? mountComputerFileGrid(host, {
      sortHost: actions,
      label: 'Favorites', viewMode: fileView, isVideo: false, currentId, technical, loadImage, windowOptions, onOffline,
      sortColumns: sort.columns, allowDefaultSort: true, defaultSortLabel: 'Custom order',
      selectionListId: FAVORITES_LIST,
      selectionStarTitle: 'Remove only this item from Favorites (F)',
      dragSource: favoriteDragSource,
      reorderDrop: favoriteReorderDrop,
      actionVersionOf: (entry) => favoriteGroupsSnapshot().namesOf(computerItemId(entry)).join(', '),
      cardAction(at, ownerDoc) {
        const entry = at.item.entry;
        const favId = computerItemId(entry);
        const title = favoriteTitle(entry);
        const names = favoriteGroupsSnapshot().namesOf(favId);
        const btn = ownerDoc.createElement('button');
        btn.type = 'button';
        btn.className = 'btn computer-row-lists';
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        btn.textContent = names.length ? names.join(', ') : 'List\u2026';
        btn.title = names.length ? `Favorites lists: ${names.join(', ')}` : 'Add to a Favorites list';
        btn.setAttribute('aria-label', `Category for ${title}: ${names.join(', ') || 'none'}`);
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          const currentEntry = at.item.entry;
          toggleCategoryMenu(btn, null, { id: computerItemId(currentEntry), title: favoriteTitle(currentEntry) });
        });
        return btn;
      },
      onSort: (column, descending) => sort.setChoice(column == null ? null : { column, descending }),
      onPlay(_index, entry, options, target) {
        if (entry.missing) return onMissing(target);
        if (isAudioSnippet(entry)) return play([entry], 0, undefined, undefined, target);
        return play(playable, playable.indexOf(entry), options, currentScope(), target);
      },
    })
    : mountComputerTable(host, {
      columns, onSort: sort.onSort, layout: 'songs', columnGroup: 'favorites', label: 'Favorites', currentId, technical, windowOptions, onOffline,
      selectionListId: FAVORITES_LIST,
      selectionStarTitle: 'Remove only this item from Favorites (F)',
      dragSource: favoriteDragSource,
      reorderDrop: favoriteReorderDrop,
      onPlay(_index, entry, options, target) {
        if (entry.missing) return onMissing(target);
        if (isAudioSnippet(entry)) return play([entry], 0, undefined, undefined, target);
        return play(playable, playable.indexOf(entry), options, currentScope(), target);
      },
    });

  function nudgeFavorites(keys, delta) {
    if (sort.choice) return;
    const shown = visibleIds();
    const moving = new Set(keys.map(favoriteDragId));
    const indexes = [];
    shown.forEach((id, index) => { if (moving.has(id)) indexes.push(index); });
    if (!indexes.length) return;
    if (delta < 0 ? indexes[0] === 0 : indexes.at(-1) === shown.length - 1) return;
    const toIndex = delta < 0 ? indexes[0] - 1 : indexes[indexes.length - 1] + 2;
    moveFavoriteKeys([...moving], toIndex);
  }
  function onFavoriteKeydown(event) {
    handleListKeydown(event, table, FAVORITES_LIST, removeSelection, nudgeFavorites);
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
      kind: entry?.kind || (item.type === 'video' ? 'video' : 'audio'),
      folder: entry?.folder,
      rel: entry?.rel,
      art: entry?.art,
      has_cover: entry?.has_cover,
      year: entry?.year,
      size: entry?.size,
      height: entry?.height,
      vcodec: entry?.vcodec,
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
    const filtered = searchEntries(filterByGroup(resolved), lastQuery || '');
    const next = sort.choice ? sort.apply(filtered) : filtered;
    // Availability can replace every row object without changing the play order.
    if (lastFilter && (lastFilter.query !== lastQuery || lastFilter.group !== selectedGroup || lastFilter.sort !== sort.choice
        || next.length !== visible.length || next.some((entry, index) => entry.id !== visible[index].id))) {
      onNavigate?.();
    }
    lastFilter = { query: lastQuery, group: selectedGroup, sort: sort.choice };
    if (forceTable || next.length !== visible.length || next.some((entry, index) => entry !== visible[index])) {
      const lostLastRow = !next.length && table.viewport.contains(doc.activeElement);
      visible = next;
      playable = visible.filter((entry) => !entry.missing && !isAudioSnippet(entry));
      table.update(visible, sort.choice, resetScroll ? 0 : saved?.top,
        saved && (saved.key != null || saved.anchorKey != null) ? saved : null, [], true);
      if (lostLastRow) onEmptyFocus?.();
    }
    actions.hidden = !ordered.length;
    playAll.disabled = !playable.length;
    shuffle.disabled = !playable.some((entry) => !isAudiobook(entry));
    syncShuffle();
    if (table.setHidden) table.setHidden(!visible.length);
    else table.viewport.hidden = !visible.length;
    api.empty = visible.length ? '' : (selectedGroup ? 'No starred files in this list.' : empty('favorites'));
  }

  const unsubGroups = subscribe(FAVORITE_GROUPS_EVENT, () => {
    if (!ordered.length) return;
    applyFilter(false, null, true);
  });

  const api = {
    ...table,
    sortChoice: () => sort.choice,
    location() {
      const row = table.focusedRow?.();
      const anchor = !row ? table.captureAnchor?.() : null;
      return {
        top: table.position?.() ?? table.viewport.scrollTop,
        sort: sort.choice,
        group: selectedGroup,
        ...(row || anchor || null),
      };
    },
    syncShuffle,
    update(favorites, snapshot, query, resetScroll, saved, order) {
      const orderChanged = order !== lastOrder;
      const tech = Boolean(technical?.());
      const techChanged = lastTechnical !== tech;
      lastTechnical = tech;
      const changed = stars !== favorites || orderChanged || techChanged || revision !== snapshot.revision || items !== snapshot.items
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
      if (onDrop) host.removeAttribute('data-favorites-drop');
      host.removeEventListener('dragover', externalDrop);
      host.removeEventListener('drop', externalDrop);
      table.viewport.removeEventListener('keydown', onFavoriteKeydown);
      closeCategoryMenu({ restoreFocus: false });
      unwatchSelection?.();
      removeSelected.remove();
      unsubGroups();
      table.destroy();
      actions.remove();
    },
  };
  return api;
}
