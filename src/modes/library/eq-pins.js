import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { isContentAllowed } from '../../lib/content-rating.js';
import { bindEqDrop, clearEqOnContext, closeEqQuickMenu, isEqPresetDrag, openEqQuickMenu, releaseEqControl } from '../../lib/eq-quick-menu.js';
import { hasStationEqPin, resolveEqPin } from '../../lib/eq-station-pins.js';
import { loadComputerEqPins, loadEqState } from '../../lib/eq-store.js';
import { UNCATEGORIZED } from '../../lib/favorite-groups.js';
import { getPlaylists } from '../../lib/playlists.js';
import { isComputerFavoriteId } from '../../lib/profile-storage.js';
import { getSourceLabel } from '../../lib/sources.js';
import { getState, subscribe } from '../../lib/state.js';
import { isPlaceholderFavorite } from '../../lib/station-stream-addresses.js';
import { filterItems } from './filter.js';
import { isPersonalSource, libraryPool } from './personal.js';
import { ui } from './shell-refs.js';
import { view } from './state.js';
import { el } from './utils.js';

function eligible(item) {
  return typeof item?.id === 'string' && item.id && (item.id.length <= 512 || isComputerFavoriteId(item.id))
    && !isWebBookmarkItem(item) && !isPlaceholderFavorite(item) && !item.__contentHidden
    && !item.__snapshotOffline && !item.__computerOffline && !item.__computerMissing
    && isContentAllowed(item, getState().settings);
}

// One profile read per render pass, with no retained references to unmounted cards.
let snapshot;
function pinFor(target) {
  if (!target) return null;
  if (!snapshot) {
    snapshot = { pins: loadComputerEqPins(), eq: loadEqState() };
    queueMicrotask(() => { snapshot = null; });
  }
  return resolveEqPin(target, snapshot.pins, snapshot.eq);
}

const zones = new WeakMap();
function setZone(node, target) {
  let zone = zones.get(node);
  if (!zone) {
    zone = { target };
    zone.sync = bindEqDrop(node, ({ commit } = {}) => commit && zone.resolve ? zone.resolve() : zone.target);
    zones.set(node, zone);
  } else {
    zone.target = target;
    zone.sync();
  }
  return zone;
}

export function stationEqControl(node, host, item, detail = false) {
  const target = eligible(item) ? { kind: 'stations', ids: [item.id], name: item.title || 'Untitled' } : null;
  const previous = zones.get(node)?.target;
  if (previous?.ids[0] === target?.ids[0] && previous?.name === target?.name) return;
  const zone = setZone(node, target);
  if (!target) {
    releaseEqControl(node);
    zone.button?.remove();
    zone.button = zone.paint = null;
    return;
  }
  const button = zone.button ||= el('button', {
    className: detail ? 'btn detail-eq' : 'card-eq', text: 'EQ',
    attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    on: {
      click(event) {
        event.stopPropagation();
        if (button.getAttribute('aria-expanded') === 'true') closeEqQuickMenu({ restoreFocus: true });
        else openEqQuickMenu(button, { target: zone.target });
      },
      contextmenu: event => clearEqOnContext(event, zone.target),
      dblclick: event => event.stopPropagation(),
    },
  });
  if (button.parentNode !== host) host.appendChild(button);
  zone.paint = () => {
    const pin = pinFor(zone.target);
    if (button === document.activeElement && !detail && !pin) node.__open?.focus();
    button.hidden = !detail && !pin;
    button.classList.toggle('is-pinned', Boolean(pin));
    button.title = pin ? 'EQ: ' + pin.preset.name + ' (right-click to clear)' : 'Pin EQ to ' + target.name;
    button.setAttribute('aria-label', pin ? target.name + ', ' + button.title : button.title);
  };
  zone.paint();
}

export function retireStationEq(node) {
  const zone = zones.get(node);
  if (!zone) return;
  zone.target = zone.paint = null;
  zone.sync();
  releaseEqControl(node);
}

subscribe('eq-change', () => {
  snapshot = null;
  for (const node of ui.resultsHost?.children || []) zones.get(node)?.paint?.();
  for (const node of ui.categoryChips?.children || []) zones.get(node)?.paint?.();
  zones.get(ui.detailEqHeader)?.paint?.();
});

function collection(ids, name, location, noun = 'station') {
  if (!ids?.size) return null;
  const description = ids.size + ' ' + noun + (ids.size === 1 ? '' : 's') + ' in ' + location;
  return { kind: 'stations', ids: [...ids], name, description };
}

function include(map, key, id) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(id);
}

export function syncCategoryPins(favorites, groups) {
  const buckets = new Map();
  for (const item of favorites) {
    if (!eligible(item)) continue;
    include(buckets, '', item.id);
    const memberships = groups.groupsOf(item.id);
    if (!memberships.length) include(buckets, UNCATEGORIZED, item.id);
    for (const id of memberships) include(buckets, id, item.id);
  }
  for (const button of ui.categoryChips.children) {
    const key = button.getAttribute('data-category');
    const name = button.children[0].textContent;
    const target = collection(buckets.get(key), name, '"' + name + '"');
    const zone = setZone(button, target);
    zone.title ??= button.getAttribute('title') || name;
    zone.paint = () => {
      const pin = pinFor(target);
      button.classList.toggle('is-eq-pinned', Boolean(pin));
      const mixed = target && hasStationEqPin(target, snapshot?.pins || loadComputerEqPins(), snapshot?.eq || loadEqState());
      button.setAttribute('title', zone.title + (pin ? ' - EQ: ' + pin.preset.name + ' (right-click to clear)'
        : mixed ? ' - Right-click to clear EQ pins' : ''));
      if (pin) button.setAttribute('aria-description', 'EQ preset: ' + pin.preset.name);
      else button.removeAttribute('aria-description');
    };
    zone.paint();
  }
}

// Type and sidebar targets can span the entire catalog. Release those
// snapshots on drop, Escape or a cancelled native drag.
const temporaryZones = new Map();
function typeTargets(targets, group, items, location) {
  const buckets = new Map();
  for (const item of items) {
    if (!eligible(item)) continue;
    include(buckets, '', item.id);
    include(buckets, item.type, item.id);
  }
  for (const button of group.children) {
    const key = button.getAttribute('data-type');
    if (key === 'web') continue;
    const label = button.textContent;
    const noun = key ? label + ' channel' : 'station';
    const target = collection(buckets.get(key), label, location, noun);
    if (target) targets.set(button, target);
  }
}

// A type drop replaces the current type filter while keeping the query.
function collectionDropTargets() {
  const targets = new Map();
  if (isPersonalSource() && ui.personalType) {
    const items = filterItems(libraryPool(), { ignorePersonalTypes: true });
    if (view.activeSource === 'favorites') {
      typeTargets(targets, ui.personalType, items, 'Favorites');
    } else {
      const playlist = getPlaylists().find(list => list.id === view.playlistId);
      typeTargets(targets, ui.personalType, items, playlist ? '"' + playlist.name + '"' : 'My Playlists');
    }
  } else if (ui.browseType && !view.activeSource.startsWith('type:')) {
    const items = filterItems([...view.items, ...view.computerHits], { ignoreBrowseTypes: true });
    typeTargets(targets, ui.browseType, items, view.activeSource === 'all' ? 'All Sources' : getSourceLabel(view.activeSource));
  }
  const rows = ui.sidebar?.querySelectorAll?.('.source-item') || [];
  if (!rows.length) return targets;
  const buckets = new Map();
  for (const item of [...view.items, ...view.computerHits]) {
    if (!eligible(item) || getState().settings.enabledSources[item.source] === false) continue;
    include(buckets, 'type:' + item.type, item.id);
    if (item.source === 'iptv-org') include(buckets, item.source, item.id);
  }
  for (const row of rows) {
    const key = row.dataset.source;
    if (key !== 'iptv-org' && !key?.startsWith('type:')) continue;
    const label = row.querySelector('.source-label')?.textContent || getSourceLabel(key);
    const target = collection(buckets.get(key), label, 'loaded ' + label + ' results');
    if (target) targets.set(row, target);
  }
  return targets;
}

// Right-click clears the pins in the collection. The keyboard menu offers preset choices.
export function bindCollectionEqMenus(root) {
  const open = event => {
    if (event.type === 'keydown'
        && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    const chip = event.target?.closest?.('.category-chip, .personal-type > .chip, .source-item');
    if (!chip) return;
    const scope = view.activeSource;
    const playlist = view.playlistId;
    const resolveTarget = () => {
      if (!root.contains(chip) || view.activeSource !== scope || view.playlistId !== playlist) return null;
      return chip.classList.contains('category-chip') ? zones.get(chip)?.target : collectionDropTargets().get(chip);
    };
    const target = resolveTarget();
    if (event.type === 'contextmenu' && !chip.classList.contains('source-item')
        && clearEqOnContext(event, target)) return;
    if (!target || !openEqQuickMenu(chip, { target, resolveTarget })) return;
    event.preventDefault();
    event.stopPropagation();
  };
  let inspected;
  const inspect = event => {
    const chip = event.target?.closest?.('.personal-type > .chip');
    if (!chip) return;
    inspected = chip;
    paintTypeTitle();
  };
  function paintTypeTitle() {
    if (!inspected || !root.contains(inspected)) return;
    const target = collectionDropTargets().get(inspected);
    const pins = loadComputerEqPins();
    const eq = loadEqState();
    const pin = target && resolveEqPin(target, pins, eq);
    if (pin) inspected.setAttribute('title', 'EQ: ' + pin.preset.name + ' (right-click to clear)');
    else if (target && hasStationEqPin(target, pins, eq)) inspected.setAttribute('title', 'Right-click to clear EQ pins');
    else if (/right-click to clear/i.test(inspected.getAttribute('title') || '')) inspected.removeAttribute('title');
  }
  const unwatch = subscribe('eq-change', paintTypeTitle);
  root.addEventListener('contextmenu', open);
  root.addEventListener('keydown', open);
  root.addEventListener('pointerover', inspect);
  root.addEventListener('focusin', inspect);
  return () => {
    unwatch();
    root.removeEventListener('contextmenu', open);
    root.removeEventListener('keydown', open);
    root.removeEventListener('pointerover', inspect);
    root.removeEventListener('focusin', inspect);
  };
}

function syncCollectionDropTargets(targets = collectionDropTargets()) {
  for (const [node, zone] of temporaryZones) {
    if (targets.has(node)) continue;
    zone.target = zone.resolve = null;
    zone.sync();
    temporaryZones.delete(node);
  }
  for (const [node, target] of targets) {
    const zone = setZone(node, target);
    // Catalog results can arrive during a native drag. Recheck membership
    // only at drop time, while dragenter and dragover use the snapshot.
    zone.resolve = () => collectionDropTargets().get(node);
    temporaryZones.set(node, zone);
  }
}

subscribe('eq-drag-start', () => syncCollectionDropTargets());
subscribe('eq-drag-end', () => syncCollectionDropTargets(new Map()));
for (const event of ['favorites-change', 'playlists-change', 'content-policy-change', 'content-rating-change', 'settings-change']) {
  subscribe(event, () => {
    if (isEqPresetDrag()) queueMicrotask(() => {
      if (isEqPresetDrag()) syncCollectionDropTargets();
    });
  });
}
