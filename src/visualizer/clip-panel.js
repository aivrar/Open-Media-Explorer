/**
 * The Clip Scenes section of the Visualizer panel (as fx-panel.js and
 * overlay-panel.js): Scenes | Clips | Mix | Blend at the top, the clip playing now,
 * its look, where clips come from, how often they change, the search and
 * My Clips. It holds no state of its own: clip-controller.js passes what to
 * show (showClipPanel) and gets the choices back through the handlers given
 * to wireClipPanel. Rows of results and saved clips answer through one
 * listener on their list (data-act, data-index), so rebuilding them adds no
 * listeners.
 */

import {
  VISUALIZER_CLIP_BARS, VISUALIZER_CLIP_BLEND_MAX, VISUALIZER_CLIP_BLEND_MIN, VISUALIZER_CLIP_BLEND_STEP,
  VISUALIZER_CLIP_FITS, VISUALIZER_CLIP_MASKS, VISUALIZER_CLIP_MODES, VISUALIZER_CLIP_SHUFFLE,
} from '../lib/visualizer-settings.js';
import {
  CLIP_BLENDS, CLIP_BLEND_ORDER, CLIP_FITS, CLIP_MASKS, CLIP_STYLES, CLIP_STYLE_ORDER,
} from './clip-renderer.js';
import { CLIP_QUICK_CHIPS, CLIP_SOURCE_CHOICES, CLIP_SOURCE_LABELS } from './clip-cards.js';

// Kept ASCII in the source: a star (empty, filled) and the remove cross.
const STAR_EMPTY = String.fromCharCode(0x2606);
const STAR_FULL = String.fromCharCode(0x2605);
const CROSS = String.fromCharCode(0xd7);

/** Most search results listed at once. */
export const CLIP_RESULTS_SHOWN = 12;

export const CLIP_MODE_CHOICES = Object.freeze([['scenes', 'Scenes'], ['clips', 'Clips'], ['mix', 'Mix'], ['blend', 'Blend']]);
const SHUFFLE_CHOICE = Object.freeze([VISUALIZER_CLIP_SHUFFLE, 'Shuffle']);
export const CLIP_BLEND_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...CLIP_BLEND_ORDER.map((id) => [id, CLIP_BLENDS[id].label])]);
export const CLIP_STYLE_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...CLIP_STYLE_ORDER.map((id) => [id, CLIP_STYLES[id].label])]);
export const CLIP_FIT_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...VISUALIZER_CLIP_FITS.map((id) => [id, CLIP_FITS[id].label])]);
export const CLIP_BAR_CHOICES = Object.freeze(VISUALIZER_CLIP_BARS.map((bars) => [bars, `${bars} bars`]));
/** Show upgrade phase 4: the silhouette mask (Blend), the change between
 *  clips and Bar-Locked Loops, each with Shuffle last. */
export const CLIP_MASK_CHOICES = Object.freeze([...VISUALIZER_CLIP_MASKS.map((id) => [id, CLIP_MASKS[id].label]), SHUFFLE_CHOICE]);
export const CLIP_TRANSITION_CHOICES = Object.freeze([
  ['smooth', 'Smooth fade'], ['static', 'TV static (channel surf)'], ['cut', 'Clean cut'], SHUFFLE_CHOICE,
]);
export const CLIP_LOOP_CHOICES = Object.freeze([['off', 'Off'], [1, '1 bar'], [2, '2 bars'], [4, '4 bars'], SHUFFLE_CHOICE]);
/** The "Search in" toggles: every source but 'all', in the panel's order. */
export const CLIP_SOURCE_TOGGLES = Object.freeze(CLIP_SOURCE_CHOICES.filter(([id]) => id !== 'all'));

export const CLIP_TEXT = Object.freeze({
  mode: 'Scene source',
  modeTitle: 'Scenes: the visualizer scenes only. Clips: video clips only. Mix: video clips take turns with the scenes. Blend: a video clip laid over the live scene.',
  modeTitles: Object.freeze({
    scenes: 'Show the visualizer scenes only',
    clips: 'Show video clips only',
    mix: 'Mix video clips with the visualizer scenes',
    blend: 'Lay a styled video clip over the live scene with a layer blend mode',
  }),
  blend: 'Blend',
  blendTitle: 'How the clip is laid over the scene, as in a video editor: Screen and Add brighten, Overlay adds contrast, Multiply and Darken darken, Difference inverts, Lighten keeps the brighter, Normal fades the clip over the scene. Shuffle picks a new one at every clip.',
  strength: 'Clip strength',
  hint: 'Choose Clips, Mix or Blend to show muted video clips styled by the music, or press Play on any clip below.',
  shuffle: 'Shuffle',
  look: 'Look',
  fit: 'Framing',
  fitTitle: 'Fill window: the clip fills the window. Mirror fill: the whole clip is centered and the rest of the window is filled with its mirror. Fit whole clip: the whole clip is shown, nothing is cut off.',
  loadingTitle: (title) => `Loading "${title}"...`,
  pool: 'Play from',
  poolTitle: 'Free-Flow: clips from your last search. My Clips: only the clips you added.',
  poolSearch: 'Free-Flow',
  poolSaved: (count) => `My Clips (${count})`,
  poolEmpty: 'No clips added yet: Free-Flow is used until you add one.',
  bars: 'Change every',
  mask: 'Silhouette mask',
  maskTitle: 'Blend only: the scene shows only through the bright shapes of the clip (Luma), its moving shapes (Motion) or its dark shapes (Inverted), with a soft glowing edge. Shuffle picks a new one at every clip.',
  transition: 'Clip change',
  transitionTitle: 'How one clip gives way to the next: a smooth fade, a short burst of dim TV static, or a clean cut. With reduced motion the change is always a smooth fade.',
  loop: 'Bar loop',
  loopTitle: 'Replay the same stretch of the clip every 1, 2 or 4 bars, in time with the music. Shuffle picks a new length at every clip.',
  source: 'Search in',
  folders: 'Music-Type / Folder',
  allFolders: 'Search all folders in the selected clip sources',
  folderTitle: 'MP4, M4V and WebM in WorldMediaWindows-data/clips. Search to refresh.',
  sourceTitle: (label) => `Search ${label} for clips`,
  sourceLast: 'At least one source stays on.',
  search: 'Search',
  searchLabel: 'Search clips',
  placeholder: 'Search clips (cartoons, dance, space...)',
  chips: 'Quick searches',
  results: 'Search results',
  searching: 'Searching...',
  noResults: 'No playable clips found. Try another search or source.',
  searchFailed: 'The search did not work. Check the connection and try again.',
  play: 'Play',
  playTitle: (title) => `Play ${title} now`,
  add: '+ Add',
  addTitle: (title) => `Add ${title} to My Clips`,
  added: 'Saved',
  addedTitle: (title) => `${title} is in My Clips: click to remove it`,
  saved: 'My Clips',
  remove: (title) => `Remove ${title} from My Clips`,
  now: 'Now playing',
  ready: 'Clip ready',
  next: 'Next',
  nextTitle: 'Next clip',
  save: 'Add this clip to My Clips',
  unsave: 'In My Clips: click to remove it',
  hide: 'Hide',
  hideTitle: 'Never show this clip again',
  status: Object.freeze({
    loading: 'Loading a clip...',
    failed: 'A clip would not play, trying another...',
    playFailed: 'That clip would not play. Try another clip.',
    waiting: 'Finding clips...',
    none: 'No clips to play. Search for some below.',
    noGraphics: 'Clips cannot be drawn on this computer.',
  }),
});

function segments(el, label, title, choices, attribute) {
  const field = el('div', 'viz-field viz-clip-segfield', { role: 'group', 'aria-label': label, title });
  const buttons = choices.map(([id, text]) => el('button', 'viz-seg', {
    type: 'button', [attribute]: id, 'aria-pressed': 'false',
  }, text));
  const group = el('div', 'viz-segments');
  group.append(...buttons);
  field.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, label), group);
  return { field, buttons };
}

/**
 * The body of section `section` ('Clip Scenes'). `el` and `selectField`
 * are the panel's own makers (index.js).
 */
export function buildClipPanel({ el, selectField, section, packsDrawer }) {
  const mode = segments(el, CLIP_TEXT.mode, CLIP_TEXT.modeTitle, CLIP_MODE_CHOICES, 'data-clip-mode');
  for (const button of mode.buttons) button.setAttribute('title', CLIP_TEXT.modeTitles[button.getAttribute('data-clip-mode')]);
  const hint = el('p', 'viz-mood viz-clip-hint', {}, CLIP_TEXT.hint);
  // The clip playing now: its name and source, a status line, Next, Save, Hide.
  const now = el('div', 'viz-clip-now', { role: 'group', 'aria-label': CLIP_TEXT.now });
  const nowTitle = el('span', 'viz-clip-now-title');
  const nowSource = el('span', 'viz-clip-tag');
  const nowHead = el('div', 'viz-clip-now-head');
  nowHead.append(nowTitle, nowSource);
  const status = el('p', 'viz-mood viz-clip-status', { 'aria-live': 'polite' });
  status.hidden = true;
  const nextButton = el('button', 'viz-btn viz-clip-next', { type: 'button', title: CLIP_TEXT.nextTitle }, CLIP_TEXT.next);
  const saveButton = el('button', 'viz-btn viz-clip-save', {
    type: 'button', 'aria-pressed': 'false', 'aria-label': CLIP_TEXT.save, title: CLIP_TEXT.save,
  }, STAR_EMPTY);
  const hideButton = el('button', 'viz-btn viz-clip-hide', { type: 'button', title: CLIP_TEXT.hideTitle }, CLIP_TEXT.hide);
  const nowButtons = el('div', 'viz-clip-now-row');
  nowButtons.append(nextButton, saveButton, hideButton);
  now.append(nowHead, nowButtons);
  now.hidden = true;
  const styleField = selectField(CLIP_TEXT.look, 'viz-clip-style', CLIP_STYLE_CHOICES);
  const fitField = selectField(CLIP_TEXT.fit, 'viz-clip-fit', CLIP_FIT_CHOICES);
  fitField.field.setAttribute('title', CLIP_TEXT.fitTitle);
  const pool = segments(el, CLIP_TEXT.pool, CLIP_TEXT.poolTitle, [['search', CLIP_TEXT.poolSearch], ['saved', CLIP_TEXT.poolSaved(0)]], 'data-clip-pool');
  const poolNote = el('p', 'viz-fx-note viz-clip-pool-note', { 'aria-live': 'polite' }, CLIP_TEXT.poolEmpty);
  poolNote.hidden = true;
  const barsField = selectField(CLIP_TEXT.bars, 'viz-clip-bars', CLIP_BAR_CHOICES);
  const blendField = selectField(CLIP_TEXT.blend, 'viz-clip-blend', CLIP_BLEND_CHOICES);
  blendField.field.setAttribute('title', CLIP_TEXT.blendTitle);
  const strengthField = el('label', 'viz-field viz-bright-field viz-clip-strength-field');
  const strengthSlider = el('input', 'viz-brightness viz-clip-strength', {
    type: 'range',
    min: String(VISUALIZER_CLIP_BLEND_MIN),
    max: String(VISUALIZER_CLIP_BLEND_MAX),
    step: String(VISUALIZER_CLIP_BLEND_STEP),
    'aria-label': CLIP_TEXT.strength,
  });
  const strengthValue = el('span', 'viz-bright-value', { 'aria-hidden': 'true' });
  strengthField.append(el('span', 'viz-label', {}, CLIP_TEXT.strength), strengthSlider, strengthValue);
  const maskField = selectField(CLIP_TEXT.mask, 'viz-clip-mask', CLIP_MASK_CHOICES);
  maskField.field.setAttribute('title', CLIP_TEXT.maskTitle);
  const transitionField = selectField(CLIP_TEXT.transition, 'viz-clip-transition', CLIP_TRANSITION_CHOICES);
  transitionField.field.setAttribute('title', CLIP_TEXT.transitionTitle);
  const loopField = selectField(CLIP_TEXT.loop, 'viz-clip-loop', CLIP_LOOP_CHOICES);
  loopField.field.setAttribute('title', CLIP_TEXT.loopTitle);
  const more = el('div', 'viz-section-more viz-clip-more');
  more.append(styleField.field, fitField.field, blendField.field, strengthField, maskField.field, pool.field, poolNote, barsField.field,
    transitionField.field, loopField.field);
  // Search & Add: "Search in" any mix of sources (toggle chips).
  const sourceField = el('div', 'viz-field viz-clip-sourcefield');
  const sourceGroup = el('div', 'viz-clip-sources', { role: 'group', 'aria-label': CLIP_TEXT.source });
  const sourceButtons = CLIP_SOURCE_TOGGLES.map(([id, label]) => el('button', 'viz-btn viz-clip-source', {
    type: 'button', 'data-clip-source': id, 'aria-pressed': 'false', title: CLIP_TEXT.sourceTitle(label),
  }, label));
  sourceGroup.append(...sourceButtons);
  sourceField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, CLIP_TEXT.source), sourceGroup);
  const foldersField = el('div', 'viz-field viz-clip-sourcefield viz-clip-folders-field');
  const foldersGroup = el('div', 'viz-clip-sources viz-clip-folders', { role: 'group', 'aria-label': CLIP_TEXT.folders });
  foldersField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, CLIP_TEXT.folders), foldersGroup);
  foldersField.hidden = true;
  const input = el('input', 'viz-clip-input', {
    type: 'search', placeholder: CLIP_TEXT.placeholder, 'aria-label': CLIP_TEXT.searchLabel, maxlength: '120',
  });
  const searchButton = el('button', 'viz-btn viz-clip-go', { type: 'button' }, CLIP_TEXT.search);
  const searchRow = el('div', 'viz-clip-search-row');
  searchRow.append(input, searchButton);
  const chips = el('div', 'viz-clip-chips', { role: 'group', 'aria-label': CLIP_TEXT.chips });
  const chipButtons = CLIP_QUICK_CHIPS.map((word) => el('button', 'viz-btn viz-clip-chip', { type: 'button', 'data-chip': word }, word));
  chips.append(...chipButtons);
  const searchNote = el('p', 'viz-mood viz-clip-search-note', { 'aria-live': 'polite' });
  searchNote.hidden = true;
  const results = el('div', 'viz-clip-results', { role: 'list', 'aria-label': CLIP_TEXT.results });
  results.hidden = true;
  const savedHead = el('p', 'viz-label viz-clip-saved-head', {}, CLIP_TEXT.saved);
  const savedList = el('div', 'viz-clip-saved', { role: 'list', 'aria-label': CLIP_TEXT.saved });
  const savedBox = el('div', 'viz-clip-saved-box');
  savedBox.append(savedHead, savedList);
  savedBox.hidden = true;
  const searchBox = el('div', 'viz-clip-search');
  searchBox.append(sourceField, foldersField);
  if (packsDrawer) searchBox.append(packsDrawer.button, packsDrawer.drawer);
  searchBox.append(searchRow, chips, searchNote, results, savedBox);
  section.body.append(mode.field, hint, now, status, more, searchBox);
  return {
    el,
    section,
    modeButtons: mode.buttons,
    hint,
    now,
    nowTitle,
    nowSource,
    status,
    nextButton,
    saveButton,
    hideButton,
    more,
    styleSelect: styleField.select,
    fitSelect: fitField.select,
    blendField: blendField.field,
    blendSelect: blendField.select,
    strengthField,
    strengthSlider,
    strengthValue,
    maskField: maskField.field,
    maskSelect: maskField.select,
    transitionField: transitionField.field,
    transitionSelect: transitionField.select,
    loopField: loopField.field,
    loopSelect: loopField.select,
    poolButtons: pool.buttons,
    poolNote,
    barsField: barsField.field,
    barsSelect: barsField.select,
    sourceField,
    sourceButtons,
    foldersField,
    foldersGroup,
    input,
    searchButton,
    chipButtons,
    searchNote,
    results,
    savedBox,
    savedList,
    shownResults: '',
    shownSaved: '',
  };
}

function row(el, clip, index, savedIds, kind) {
  const item = el('div', 'viz-clip-row', { role: 'listitem' });
  if (kind === 'result') {
    const title = el('span', 'viz-clip-title', { title: clip.title }, clip.title);
    const tag = el('span', 'viz-clip-tag', {}, CLIP_SOURCE_LABELS[clip.source] || clip.source);
    const play = el('button', 'viz-btn viz-clip-play', {
      type: 'button', 'data-act': 'play', 'data-index': String(index), title: CLIP_TEXT.playTitle(clip.title),
    }, CLIP_TEXT.play);
    const isSaved = savedIds.has(clip.id);
    const add = el('button', `viz-btn viz-clip-add${isSaved ? ' viz-clip-added' : ''}`, {
      type: 'button', 'data-act': 'add', 'data-index': String(index), 'aria-pressed': isSaved ? 'true' : 'false',
      title: isSaved ? CLIP_TEXT.addedTitle(clip.title) : CLIP_TEXT.addTitle(clip.title),
    }, isSaved ? CLIP_TEXT.added : CLIP_TEXT.add);
    item.append(title, tag, play, add);
  } else {
    const title = el('button', 'viz-btn viz-clip-saved-play', {
      type: 'button', 'data-act': 'play-saved', 'data-index': String(index), title: CLIP_TEXT.playTitle(clip.title),
    }, clip.title);
    const tag = el('span', 'viz-clip-tag', {}, CLIP_SOURCE_LABELS[clip.source] || clip.source);
    const remove = el('button', 'viz-btn viz-clip-remove', {
      type: 'button', 'data-act': 'remove', 'data-index': String(index), 'aria-label': CLIP_TEXT.remove(clip.title), title: CLIP_TEXT.remove(clip.title),
    }, CROSS);
    item.append(title, tag, remove);
  }
  return item;
}

function showFolders(panel, summary, current) {
  const group = panel.foldersGroup;
  const active = group.ownerDocument?.activeElement;
  panel.foldersField.hidden = !summary || (!summary.counts.size && !current);
  if (panel.foldersField.hidden) {
    if (panel.shownFolders) {
      const focused = Array.from(group.children).includes(active);
      group.replaceChildren();
      if (focused) {
        const button = panel.sourceButtons.find((source) => source.getAttribute('aria-pressed') === 'true');
        button?.focus();
      }
    }
    panel.shownFolders = null;
    return;
  }
  if (panel.shownFolders === summary && panel.shownFolder === current) return;
  panel.shownFolder = current;
  // Keep focus on the pressed button when only the selection changed.
  const missing = current && !summary.counts.has(current) ? current : '';
  if (panel.shownFolders !== summary || panel.missingFolder !== missing) {
    const focused = active?.getAttribute('data-clip-folder');
    panel.shownFolders = summary;
    panel.missingFolder = missing;
    const pill = (id, label, count) => panel.el('button', 'viz-btn viz-clip-source viz-clip-folder', {
      type: 'button', 'data-clip-folder': id, title: id || CLIP_TEXT.allFolders,
    }, label + ' (' + count + ')');
    const counts = new Map(summary.counts);
    if (missing) counts.set(missing, 0);
    group.replaceChildren(pill('', 'All', summary.total),
      ...[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([id, count]) => {
        const label = id.replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replaceAll('/', ' / ');
        return pill(id, label, count);
      }));
    if (typeof focused === 'string') {
      const next = Array.from(group.children).find((button) => button.getAttribute('data-clip-folder') === focused);
      (next || group.children[0])?.focus();
    }
  }
  for (const button of panel.foldersGroup.children) {
    button.setAttribute('aria-pressed', button.getAttribute('data-clip-folder') === current ? 'true' : 'false');
  }
}

/**
 * Shows `view`: { mode, style, pool, bars, source, query, saved, results,
 * searching, searchNote, active, status, isActiveSaved, mask, transition,
 * loop }.
 */
export function showClipPanel(panel, view) {
  const { el } = panel;
  for (const button of panel.modeButtons) {
    button.setAttribute('aria-pressed', button.getAttribute('data-clip-mode') === view.mode ? 'true' : 'false');
  }
  const on = view.mode !== 'scenes';
  panel.hint.hidden = on;
  panel.more.hidden = !on;
  panel.styleSelect.value = view.style;
  if (view.fit) panel.fitSelect.value = view.fit;
  const blending = view.mode === 'blend';
  panel.blendField.hidden = !blending;
  panel.strengthField.hidden = !blending;
  if (view.blend) panel.blendSelect.value = view.blend;
  // The silhouette mask cuts the scene out: Blend only.
  panel.maskField.hidden = !blending;
  panel.maskSelect.disabled = !blending;
  if (view.mask !== undefined) panel.maskSelect.value = String(view.mask);
  if (view.transition !== undefined) panel.transitionSelect.value = String(view.transition);
  if (view.loop !== undefined) panel.loopSelect.value = String(view.loop);
  if (view.blendAmount !== undefined) {
    panel.strengthSlider.value = String(view.blendAmount);
    panel.strengthValue.textContent = `${view.blendAmount}%`;
  }
  panel.barsSelect.value = String(view.bars);
  panel.barsSelect.disabled = false;
  panel.barsField.title = '';
  const sources = Array.isArray(view.sources) ? view.sources : [];
  for (const button of panel.sourceButtons) {
    const id = button.getAttribute('data-clip-source');
    const picked = sources.includes(id);
    button.setAttribute('aria-pressed', picked ? 'true' : 'false');
    const label = CLIP_SOURCE_LABELS[id] || id;
    if (id === 'folder' || id === 'builtin') {
      const count = id === 'folder' ? view.personalCount : view.builtinCount || undefined;
      const text = count === undefined ? label : label + ' (' + count + ')';
      if (button.textContent !== text) button.textContent = text;
    }
    if (id === 'folder') {
      button.setAttribute('title', picked && sources.length === 1 ? `${CLIP_TEXT.folderTitle} ${CLIP_TEXT.sourceLast}` : CLIP_TEXT.folderTitle);
      continue;
    }
    button.setAttribute('title', picked && sources.length === 1 ? `${CLIP_TEXT.sourceTitle(label)}. ${CLIP_TEXT.sourceLast}` : CLIP_TEXT.sourceTitle(label));
  }
  showFolders(panel, (sources.includes('folder') || sources.includes('builtin')) && view.folderSummary, view.folder || '');
  const savedCount = view.saved.length;
  for (const button of panel.poolButtons) {
    const id = button.getAttribute('data-clip-pool');
    button.setAttribute('aria-pressed', id === view.pool ? 'true' : 'false');
    if (id === 'saved') {
      const label = CLIP_TEXT.poolSaved(savedCount);
      if (button.textContent !== label) button.textContent = label;
    }
  }
  panel.poolNote.hidden = !(view.pool === 'saved' && savedCount === 0);
  // Now playing.
  const active = view.active;
  panel.now.hidden = !active;
  if (active) {
    panel.now.setAttribute('aria-label', view.visible ? CLIP_TEXT.now : CLIP_TEXT.ready);
    if (panel.nowTitle.textContent !== active.title) {
      panel.nowTitle.textContent = active.title;
      panel.nowTitle.setAttribute('title', active.title);
    }
    panel.nowSource.textContent = CLIP_SOURCE_LABELS[active.source] || active.source;
    panel.saveButton.textContent = view.isActiveSaved ? STAR_FULL : STAR_EMPTY;
    panel.saveButton.setAttribute('aria-pressed', view.isActiveSaved ? 'true' : 'false');
    const label = view.isActiveSaved ? CLIP_TEXT.unsave : CLIP_TEXT.save;
    panel.saveButton.setAttribute('aria-label', label);
    panel.saveButton.setAttribute('title', label);
  }
  let statusText = view.status ? CLIP_TEXT.status[view.status] || '' : '';
  if (view.status === 'loading' && view.loadingTitle) statusText = CLIP_TEXT.loadingTitle(view.loadingTitle);
  panel.status.hidden = !statusText;
  if (panel.status.textContent !== statusText) panel.status.textContent = statusText;
  // Search note and results.
  const note = view.searching ? CLIP_TEXT.searching : (view.searchNote || '');
  panel.searchNote.hidden = !note;
  if (panel.searchNote.textContent !== note) panel.searchNote.textContent = note;
  const savedIds = new Set(view.saved.map((clip) => clip.id));
  const shown = view.results.slice(0, CLIP_RESULTS_SHOWN);
  const resultsKey = JSON.stringify(shown.map((clip) => [clip.id, clip.title, savedIds.has(clip.id)]));
  if (resultsKey !== panel.shownResults) {
    panel.shownResults = resultsKey;
    panel.results.replaceChildren(...shown.map((clip, index) => row(el, clip, index, savedIds, 'result')));
  }
  panel.results.hidden = shown.length === 0;
  const savedKey = JSON.stringify(view.saved.map((clip) => [clip.id, clip.title]));
  if (savedKey !== panel.shownSaved) {
    panel.shownSaved = savedKey;
    panel.savedList.replaceChildren(...view.saved.map((clip, index) => row(el, clip, index, savedIds, 'saved')));
  }
  panel.savedBox.hidden = savedCount === 0;
}

/** A choice's name, or "Shuffle (<the one rolled now>)". */
function rolledLabel(table, chosen, rolled, fallback) {
  const label = (id) => table[id]?.label || table[fallback].label;
  return chosen === VISUALIZER_CLIP_SHUFFLE ? `${CLIP_TEXT.shuffle} (${label(rolled)})` : label(chosen);
}

/** The section's title summary: "Off", "Clips: Neon Edge", "Mix: Shuffle
 *  (Thermal)", "Blend: Overlay" (Blend names its blend mode). `rolled`:
 *  { style, blend } in use now when the choice is Shuffle. */
export function clipSummary(mode, style, { blend = 'screen', rolled = {} } = {}) {
  if (mode === 'scenes' || !VISUALIZER_CLIP_MODES.includes(mode)) return 'Off';
  if (mode === 'blend') return `Blend: ${rolledLabel(CLIP_BLENDS, blend, rolled.blend, 'screen')}`;
  return `${mode === 'mix' ? 'Mix' : 'Clips'}: ${rolledLabel(CLIP_STYLES, style, rolled.style, 'neon_edge')}`;
}

const indexOf = (node) => Number(node?.getAttribute?.('data-index'));

/** The button (or the node itself) an event on a row list came from. */
function actOf(event) {
  let node = event?.target || null;
  for (let depth = 0; node && depth < 4; depth += 1) {
    if (node.getAttribute?.('data-act')) return node;
    node = node.parentNode || node.parentElement || null;
  }
  return null;
}

/**
 * Listeners (through `listen`, removed on destroy) calling `handlers`:
 * mode(id), style(id), blend(id), blendAmount(n), pool(id), bars(n), mask(id), transition(id), loop(value),
 * toggleSource(id), setFolder(id), search(query),
 * chip(word), next(), save(), hide(), play(index), add(index),
 * playSaved(index), remove(index).
 */
export function wireClipPanel(panel, listen, handlers) {
  for (const button of panel.modeButtons) listen(button, 'click', () => handlers.mode(button.getAttribute('data-clip-mode')));
  for (const button of panel.poolButtons) listen(button, 'click', () => handlers.pool(button.getAttribute('data-clip-pool')));
  listen(panel.styleSelect, 'change', () => handlers.style(panel.styleSelect.value));
  listen(panel.fitSelect, 'change', () => handlers.fit(panel.fitSelect.value));
  listen(panel.blendSelect, 'change', () => handlers.blend(panel.blendSelect.value));
  // Live while dragging, saved once on release.
  listen(panel.strengthSlider, 'input', () => handlers.blendAmount(Number(panel.strengthSlider.value), { save: false }));
  listen(panel.strengthSlider, 'change', () => handlers.blendAmount(Number(panel.strengthSlider.value)));
  listen(panel.barsSelect, 'change', () => handlers.bars(Number(panel.barsSelect.value)));
  if (handlers.mask) listen(panel.maskSelect, 'change', () => handlers.mask(panel.maskSelect.value));
  if (handlers.transition) listen(panel.transitionSelect, 'change', () => handlers.transition(panel.transitionSelect.value));
  if (handlers.loop) listen(panel.loopSelect, 'change', () => handlers.loop(panel.loopSelect.value));
  for (const button of panel.sourceButtons) {
    listen(button, 'click', () => handlers.toggleSource(button.getAttribute('data-clip-source')));
  }
  listen(panel.foldersGroup, 'click', (event) => {
    const id = event.target?.getAttribute?.('data-clip-folder');
    if (typeof id === 'string') handlers.setFolder(id);
  });
  listen(panel.searchButton, 'click', () => handlers.search(panel.input.value));
  listen(panel.input, 'keydown', (event) => {
    event.stopPropagation?.();
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault?.();
    handlers.search(panel.input.value);
  });
  for (const button of panel.chipButtons) {
    listen(button, 'click', () => {
      const word = button.getAttribute('data-chip');
      panel.input.value = word;
      handlers.search(word);
    });
  }
  listen(panel.nextButton, 'click', () => handlers.next());
  listen(panel.saveButton, 'click', () => handlers.save());
  listen(panel.hideButton, 'click', () => handlers.hide());
  listen(panel.results, 'click', (event) => {
    const node = actOf(event);
    if (!node) return;
    const act = node.getAttribute('data-act');
    if (act === 'play') handlers.play(indexOf(node));
    else if (act === 'add') handlers.add(indexOf(node));
  });
  listen(panel.savedList, 'click', (event) => {
    const node = actOf(event);
    if (!node) return;
    const act = node.getAttribute('data-act');
    if (act === 'play-saved') handlers.playSaved(indexOf(node));
    else if (act === 'remove') handlers.remove(indexOf(node));
  });
}
