import { computerFileFormat, computerFileKind, computerItemId, fileName, isAudioSnippet, isAudiobook, searchEntries, videoTitle } from '../lib/computer-catalog.js';
import { isComputerShuffleScopeActive, reportOfflineComputerFolder } from '../lib/computer-play.js';
import { FAVORITE_GROUPS_EVENT, favoriteGroupCounts, favoriteGroupsSnapshot, UNCATEGORIZED } from '../lib/favorite-groups.js';
import { mountComputerTable, SONG_COLUMNS } from './computer-table.js';
import { compareLocalFileStars, subscribe } from '../lib/state.js';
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

export function mountComputerFavorites(host, { play, onMissing, currentId, technical, windowOptions, empty, onEmptyFocus, onOffline = reportOfflineComputerFolder }) {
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
  host.append(actions);
  const table = mountComputerTable(host, {
    columns, layout: 'songs', label: 'Favorites', currentId, technical, windowOptions, onOffline,
    onPlay(_index, entry) {
      if (entry.missing) return onMissing();
      if (isAudioSnippet(entry)) return play([entry], 0);
      return play(playable, playable.indexOf(entry), undefined, currentScope());
    },
  });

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
    update(favorites, snapshot, query, resetScroll, saved) {
      const changed = stars !== favorites || revision !== snapshot.revision || items !== snapshot.items
        || folders !== snapshot.folders || missingFiles !== snapshot.missingFiles;
      if (items !== snapshot.items) {
        items = snapshot.items;
        directory = new Map(items.map((entry) => [entry.id, entry]));
      }
      if (folders !== snapshot.folders) {
        folders = snapshot.folders;
        folderAvailability = new Map(folders.map((folder) => [folder.id, folder.available !== false]));
      }
      if (stars !== favorites) {
        stars = favorites;
        ordered = [...favorites].sort(compareLocalFileStars);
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
      closeCategoryMenu({ restoreFocus: false });
      unsubGroups();
      table.destroy();
      actions.remove();
    },
  };
  return api;
}
