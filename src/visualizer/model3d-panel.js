/**
 * The 3D Overlays section of the Visualizer panel (as clip-panel.js): the
 * switch, the model showing now, Look / Dance / Morph, where models come
 * from, how often they change, the strength, the sources, a local file,
 * the search and the Saved models. It holds no state: model3d-controller.js
 * passes what to show (showModel3dPanel) and gets the choices back through
 * the handlers given to wireModel3dPanel. Result and saved rows answer
 * through one listener on their list (data-act, data-index).
 */

import {
  VISUALIZER_3D_BARS, VISUALIZER_3D_OPACITY_MAX, VISUALIZER_3D_OPACITY_MIN, VISUALIZER_3D_OPACITY_STEP, VISUALIZER_3D_SCALE_MAX,
  VISUALIZER_3D_SCALE_MIN, VISUALIZER_3D_SCALE_STEP, VISUALIZER_3D_SHUFFLE, VISUALIZER_3D_SOURCES,
} from '../lib/visualizer-settings.js';
import {
  MODEL3D_DANCES, MODEL3D_DANCE_ORDER, MODEL3D_MORPHS, MODEL3D_MORPH_ORDER, MODEL3D_STYLES, MODEL3D_STYLE_ORDER,
} from './model3d-renderer.js';
import { MODEL3D_RIG_MODES, MODEL3D_RIG_MODE_ORDER } from './model3d-rig.js';
import {
  MODEL3D_PACK_MAX_MODELS, MODEL3D_QUICK_CHIPS, MODEL3D_SOURCE_LABELS, formatModel3dFolder, isDownloadedPackModel3d, model3dFolderOf,
} from './model3d-search.js';

// Kept ASCII in the source: a star (empty, filled) and the remove cross.
const STAR_EMPTY = String.fromCharCode(0x2606);
const STAR_FULL = String.fromCharCode(0x2605);
const CROSS = String.fromCharCode(0xd7);

/** Most search results listed at once; My 3D Folder models past these are
 *  all listed too (up to MODEL3D_PACK_MAX_MODELS), so the whole folder can
 *  be browsed in the scrolling list. */
export const MODEL3D_RESULTS_SHOWN = 12;

const SHUFFLE_CHOICE = Object.freeze([VISUALIZER_3D_SHUFFLE, 'Shuffle']);
export const MODEL3D_STYLE_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...MODEL3D_STYLE_ORDER.map((id) => [id, MODEL3D_STYLES[id].label])]);
export const MODEL3D_DANCE_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...MODEL3D_DANCE_ORDER.map((id) => [id, MODEL3D_DANCES[id].label])]);
export const MODEL3D_MORPH_CHOICES = Object.freeze([SHUFFLE_CHOICE, ...MODEL3D_MORPH_ORDER.map((id) => [id, MODEL3D_MORPHS[id].label])]);
export const MODEL3D_BAR_CHOICES = Object.freeze(VISUALIZER_3D_BARS.map((bars) => [bars, `${bars} bars`]));
export const MODEL3D_PLACEMENT_CHOICES = Object.freeze([
  ['stage', 'Lower stage'], ['center', 'Center'], ['corners', 'Corners'], ['perimeter', 'Perimeter'], SHUFFLE_CHOICE,
]);
export const MODEL3D_BLEND_CHOICES = Object.freeze([
  ['screen', 'Screen (Holographic)'], ['normal', 'Normal (Solid)'], ['lighten', 'Additive Glow'], SHUFFLE_CHOICE,
]);
export const MODEL3D_RIG_MODE_CHOICES = Object.freeze([
  ...MODEL3D_RIG_MODE_ORDER.map((id) => [id, MODEL3D_RIG_MODES[id].label]), SHUFFLE_CHOICE,
]);
export const MODEL3D_RIG_ENERGY_CHOICES = Object.freeze([['calm', 'Calm'], ['normal', 'Normal'], ['wild', 'Wild'], SHUFFLE_CHOICE]);

export const MODEL3D_TEXT = Object.freeze({
  master: '3D Overlays on',
  masterTitle: 'Show a 3D model over the picture that spins, dances and morphs with the music',
  hint: 'Turn on to show a 3D model that spins and morphs to the tempo and tones of the music.',
  shuffle: 'Shuffle',
  look: 'Look',
  lookTitle: 'How the model is drawn. Shuffle picks a different one at every model change.',
  dance: 'Dance',
  danceTitle: 'How the model moves with the tempo: centered dances, fly-bys that rush toward you and off the sides, deep-space zooms, sweeps across the screen, and two, three or four dancers at once. Shuffle picks a different one at every model change.',
  morph: 'Morph',
  morphTitle: 'How the model\'s shape reacts to the sound. Shuffle picks a different one at every model change.',
  pool: 'Play from',
  poolTitle: 'Free-Flow: models from your last search and My 3D Folder. Saved: only the models you saved.',
  poolSearch: 'Free-Flow',
  poolSaved: (count) => `Saved (${count})`,
  poolSavedTitle: 'Only the models you saved with + Add or the star. The .glb files in My 3D Folder play in Free-Flow.',
  poolEmpty: 'No saved models yet: Free-Flow is used until you save one with + Add or the star.',
  bars: 'Change every',
  strength: 'Strength',
  scale: 'Scale',
  scaleTitle: 'How big the model is drawn. Smaller models stay further back; above 100% unlocks brief foreground close-up passes that glide past the camera.',
  placement: 'Placement',
  placementTitle: 'Where the model dances: the lower stage, the center, gliding between the corners or around the edge. The stage, corners and edge keep the middle of the show clear. Shuffle picks a different one at every model change.',
  blend: 'Layer blend',
  blendTitle: 'How the model mixes with the show. Screen: its dark parts vanish and the show shines through, like a hologram. Normal: solid. Additive Glow: it adds light. Shuffle picks a different one at every model change.',
  rigMode: 'Rig motion',
  rigModeTitle: 'Live Mix cycles through all 16 routines. Hardstyle Mix cycles through eight rave and high-kick routines. Pick any single dance to lock onto that routine. Baked clip follows the model\'s animation at the song tempo. Blended layers the live routines over the clip. Static holds the rest pose. Shuffle picks an active dance mode at each model change.',
  rigEnergy: 'Rig energy',
  rigEnergyTitle: 'How big the animated models\' moves are. Shuffle picks a different one at every model change.',
  animated: 'Animated',
  animatedTitle: 'This model has a skeleton and dances to the music',
  source: 'Search in',
  sourceTitle: (label) => `Search ${label} for 3D models`,
  sourceLast: 'At least one source stays on.',
  userPackHint: 'Put your own .glb models in the models3d folder inside WorldMediaWindows-data (subfolders work too: each one gets its own Folders button)',
  userPackNote: 'My 3D Folder: drop .glb files into WorldMediaWindows-data/models3d',
  /** The Built-in pill: its total model count once read. */
  builtinPill: (total) => (Number.isInteger(total) && total >= 0 ? `${MODEL3D_SOURCE_LABELS.builtin} (${total})` : MODEL3D_SOURCE_LABELS.builtin),
  /** The My 3D Folder pill: its model count once the folder was read. */
  userPackPill: (total) => (Number.isInteger(total) && total >= 0 ? `${MODEL3D_SOURCE_LABELS['user-pack']} (${total})` : MODEL3D_SOURCE_LABELS['user-pack']),
  userPackEmpty: 'No .glb files found in WorldMediaWindows-data/models3d yet.',
  /** The note once the folder was read: `ready` of its `total` models are in Free-Flow. */
  userPackCount: (total, ready) => {
    if (!(total > 0)) return 'My 3D Folder: 0 .glb files found in WorldMediaWindows-data/models3d';
    const models = `${total} model${total === 1 ? '' : 's'}`;
    if (ready >= total) return `My 3D Folder: ${models} ready to shuffle (WorldMediaWindows-data/models3d)`;
    return `My 3D Folder: ${ready} of ${models} in this search (WorldMediaWindows-data/models3d)`;
  },
  /** The Built-in pack and My 3D Folder subfolder buttons. */
  folders: 'Folders',
  foldersTitle: 'Show and shuffle only the models in one folder or downloaded pack',
  folderAll: (count) => `All (${count})`,
  folderAllTitle: 'Every model from the folders in this search',
  folderRoot: 'Top folder',
  folderBuiltinRoot: 'Starter Built-ins',
  folderPill: (label, count) => `${label} (${count})`,
  folderPillTitle: (label) => `Only the models in ${label}`,
  folderTagTitle: (folder) => `In My 3D Folder: ${folder}`,
  folderBuiltinTagTitle: (folder) => `In Built-in pack: ${folder}`,
  rigNote: 'Applies to Animated models (Built-in, My 3D Folder or any rigged .glb).',
  groupLook: 'Appearance',
  groupStage: 'Stage & Blend',
  groupRig: 'Rig Animation',
  groupSources: 'Rotation & Sources',
  open: 'Open .glb / .stl',
  openTitle: 'Show a .glb or .stl 3D model from this computer',
  search: 'Search',
  searchLabel: 'Search 3D models',
  placeholder: 'Search 3D models (skull, robot, cat...)',
  chips: 'Quick searches',
  results: 'Search results',
  searching: 'Searching...',
  noResults: 'No 3D models found. Try another search or source.',
  searchFailed: 'The search did not work. Check the connection and try again.',
  play: 'Play',
  playTitle: (title) => `Show ${title} now`,
  add: '+ Add',
  addTitle: (title) => `Add ${title} to Saved`,
  added: 'Saved',
  addedTitle: (title) => `${title} is in Saved: click to remove it`,
  saved: 'Saved 3D Models',
  remove: (title) => `Remove ${title} from Saved`,
  now: 'Now showing',
  next: 'Next',
  nextTitle: 'Next model',
  save: 'Add this model to Saved',
  unsave: 'In Saved: click to remove it',
  saveLocal: 'Models opened from this computer cannot be added',
  hide: 'Hide',
  hideTitle: 'Never show this model again',
  loadingTitle: (title) => `Loading "${title}"...`,
  status: Object.freeze({
    loading: 'Loading a model...',
    failed: 'That 3D model could not be loaded.',
    local: 'That file could not be read as a .glb or .stl model.',
    noGraphics: '3D models cannot be drawn on this computer.',
  }),
});

/** A source button's title (My 3D Folder also says where the folder is). */
function sourceTitleOf(id) {
  const title = MODEL3D_TEXT.sourceTitle(MODEL3D_SOURCE_LABELS[id] || id);
  return id === 'user-pack' ? `${title}. ${MODEL3D_TEXT.userPackHint}` : title;
}

function segments(el, label, title, choices, attribute) {
  const field = el('div', 'viz-field viz-clip-segfield viz-3d-segfield', { role: 'group', 'aria-label': label, title });
  const buttons = choices.map(([id, text]) => el('button', 'viz-seg', {
    type: 'button', [attribute]: id, 'aria-pressed': 'false',
  }, text));
  const group = el('div', 'viz-segments');
  group.append(...buttons);
  field.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, label), group);
  return { field, buttons };
}

function slider(el, label, className, min, max, step) {
  const field = el('label', `viz-field viz-bright-field viz-3d-slider ${className}-field`);
  const input = el('input', `viz-brightness ${className}`, {
    type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label,
  });
  const value = el('span', 'viz-bright-value', { 'aria-hidden': 'true' });
  field.append(el('span', 'viz-label', {}, label), input, value);
  return { field, input, value };
}

/** The body of section `section` ('3D Overlays'). `el`, `selectField` and
 *  `checkField` are the panel's own makers (index.js). `packsDrawer`
 *  (model3d-packs-panel.js): its Get 3D Packs button goes beside Open, its
 *  drawer (closed) right under that row. */
export function buildModel3dPanel({
  el, selectField, checkField, section, packsDrawer = null,
}) {
  const master = checkField(MODEL3D_TEXT.master, 'viz-3d-on');
  master.box.title = MODEL3D_TEXT.masterTitle;
  const hint = el('p', 'viz-mood viz-clip-hint viz-3d-hint', {}, MODEL3D_TEXT.hint);
  const now = el('div', 'viz-clip-now viz-3d-now', { role: 'group', 'aria-label': MODEL3D_TEXT.now });
  const nowTitle = el('span', 'viz-clip-now-title viz-3d-now-title');
  const nowSource = el('span', 'viz-clip-tag viz-3d-tag');
  const nowAnimated = el('span', 'viz-clip-tag viz-3d-tag viz-3d-animated', { title: MODEL3D_TEXT.animatedTitle }, MODEL3D_TEXT.animated);
  nowAnimated.hidden = true;
  const nowHead = el('div', 'viz-clip-now-head');
  nowHead.append(nowTitle, nowSource, nowAnimated);
  const nextButton = el('button', 'viz-btn viz-clip-next viz-3d-next', { type: 'button', title: MODEL3D_TEXT.nextTitle }, MODEL3D_TEXT.next);
  const saveButton = el('button', 'viz-btn viz-clip-save viz-3d-save', {
    type: 'button', 'aria-pressed': 'false', 'aria-label': MODEL3D_TEXT.save, title: MODEL3D_TEXT.save,
  }, STAR_EMPTY);
  const hideButton = el('button', 'viz-btn viz-clip-hide viz-3d-hide', { type: 'button', title: MODEL3D_TEXT.hideTitle }, MODEL3D_TEXT.hide);
  const nowRow = el('div', 'viz-clip-now-row');
  nowRow.append(nextButton, saveButton, hideButton);
  now.append(nowHead, nowRow);
  now.hidden = true;
  const status = el('p', 'viz-mood viz-clip-status viz-3d-status', { 'aria-live': 'polite' });
  status.hidden = true;
  const styleField = selectField(MODEL3D_TEXT.look, 'viz-3d-style', MODEL3D_STYLE_CHOICES);
  styleField.field.setAttribute('title', MODEL3D_TEXT.lookTitle);
  const danceField = selectField(MODEL3D_TEXT.dance, 'viz-3d-dance', MODEL3D_DANCE_CHOICES);
  danceField.field.setAttribute('title', MODEL3D_TEXT.danceTitle);
  const morphField = selectField(MODEL3D_TEXT.morph, 'viz-3d-morph', MODEL3D_MORPH_CHOICES);
  morphField.field.setAttribute('title', MODEL3D_TEXT.morphTitle);
  const pool = segments(el, MODEL3D_TEXT.pool, MODEL3D_TEXT.poolTitle, [['search', MODEL3D_TEXT.poolSearch], ['saved', MODEL3D_TEXT.poolSaved(0)]], 'data-3d-pool');
  pool.buttons[1].setAttribute('title', MODEL3D_TEXT.poolSavedTitle);
  const poolNote = el('p', 'viz-fx-note viz-3d-pool-note', { 'aria-live': 'polite' }, MODEL3D_TEXT.poolEmpty);
  poolNote.hidden = true;
  const placementField = selectField(MODEL3D_TEXT.placement, 'viz-3d-placement', MODEL3D_PLACEMENT_CHOICES);
  placementField.field.setAttribute('title', MODEL3D_TEXT.placementTitle);
  const blendField = selectField(MODEL3D_TEXT.blend, 'viz-3d-blend', MODEL3D_BLEND_CHOICES);
  blendField.field.setAttribute('title', MODEL3D_TEXT.blendTitle);
  const rigModeField = selectField(MODEL3D_TEXT.rigMode, 'viz-3d-rig-mode', MODEL3D_RIG_MODE_CHOICES);
  rigModeField.field.setAttribute('title', MODEL3D_TEXT.rigModeTitle);
  const rigEnergyField = selectField(MODEL3D_TEXT.rigEnergy, 'viz-3d-rig-energy', MODEL3D_RIG_ENERGY_CHOICES);
  rigEnergyField.field.setAttribute('title', MODEL3D_TEXT.rigEnergyTitle);
  // Rig motion / energy move only rigged models: said while a static one shows.
  const rigNote = el('p', 'viz-fx-note viz-3d-rig-note', {}, MODEL3D_TEXT.rigNote);
  rigNote.hidden = true;
  const barsField = selectField(MODEL3D_TEXT.bars, 'viz-3d-bars', MODEL3D_BAR_CHOICES);
  const strength = slider(el, MODEL3D_TEXT.strength, 'viz-3d-strength', VISUALIZER_3D_OPACITY_MIN, VISUALIZER_3D_OPACITY_MAX, VISUALIZER_3D_OPACITY_STEP);
  const scale = slider(el, MODEL3D_TEXT.scale, 'viz-3d-scale', VISUALIZER_3D_SCALE_MIN, VISUALIZER_3D_SCALE_MAX, VISUALIZER_3D_SCALE_STEP);
  scale.field.setAttribute('title', MODEL3D_TEXT.scaleTitle);
  // Search in: any mix of sources (toggle pills), and a local file.
  const sourceField = el('div', 'viz-field viz-clip-sourcefield viz-3d-sourcefield');
  const sourceGroup = el('div', 'viz-clip-sources viz-3d-sources', { role: 'group', 'aria-label': MODEL3D_TEXT.source });
  const sourceButtons = VISUALIZER_3D_SOURCES.map((id) => el('button', 'viz-btn viz-clip-source viz-3d-source', {
    type: 'button', 'data-3d-source': id, 'aria-pressed': 'false', title: sourceTitleOf(id),
  }, MODEL3D_SOURCE_LABELS[id]));
  sourceGroup.append(...sourceButtons);
  sourceField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, MODEL3D_TEXT.source), sourceGroup);
  const userPackNote = el('p', 'viz-fx-note viz-3d-userpack-note', {}, MODEL3D_TEXT.userPackNote);
  userPackNote.hidden = true;
  // My 3D Folder's subfolders: one pill each (shown once there is a subfolder).
  const foldersField = el('div', 'viz-field viz-clip-sourcefield viz-3d-folders-field', { title: MODEL3D_TEXT.foldersTitle });
  const foldersGroup = el('div', 'viz-clip-sources viz-3d-folders', { role: 'group', 'aria-label': MODEL3D_TEXT.folders });
  foldersField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, MODEL3D_TEXT.folders), foldersGroup);
  foldersField.hidden = true;
  const openButton = el('button', 'viz-btn viz-clip-go viz-3d-open', { type: 'button', title: MODEL3D_TEXT.openTitle }, MODEL3D_TEXT.open);
  const fileInput = el('input', 'viz-3d-file', { type: 'file', accept: '.glb,.stl', 'aria-hidden': 'true' });
  fileInput.hidden = true;
  const openRow = el('div', 'viz-clip-now-row viz-3d-open-row');
  openRow.append(openButton, ...(packsDrawer?.button ? [packsDrawer.button] : []), fileInput);
  const packsBox = packsDrawer?.drawer || null;
  if (packsBox) packsBox.hidden = true;
  const input = el('input', 'viz-clip-input viz-3d-input', {
    type: 'search', placeholder: MODEL3D_TEXT.placeholder, 'aria-label': MODEL3D_TEXT.searchLabel, maxlength: '120',
  });
  const searchButton = el('button', 'viz-btn viz-clip-go viz-3d-go', { type: 'button' }, MODEL3D_TEXT.search);
  const searchRow = el('div', 'viz-clip-search-row');
  searchRow.append(input, searchButton);
  const chips = el('div', 'viz-clip-chips', { role: 'group', 'aria-label': MODEL3D_TEXT.chips });
  const chipButtons = MODEL3D_QUICK_CHIPS.map((word) => el('button', 'viz-btn viz-clip-chip viz-3d-chip', { type: 'button', 'data-chip': word }, word));
  chips.append(...chipButtons);
  const searchNote = el('p', 'viz-mood viz-clip-search-note viz-3d-search-note', { 'aria-live': 'polite' });
  searchNote.hidden = true;
  const results = el('div', 'viz-clip-results viz-3d-results', { role: 'list', 'aria-label': MODEL3D_TEXT.results });
  results.hidden = true;
  const savedList = el('div', 'viz-clip-saved viz-3d-saved', { role: 'list', 'aria-label': MODEL3D_TEXT.saved });
  const savedBox = el('div', 'viz-clip-saved-box viz-3d-saved-box');
  savedBox.append(el('p', 'viz-label viz-clip-saved-head', {}, MODEL3D_TEXT.saved), savedList);
  savedBox.hidden = true;
  const searchBox = el('div', 'viz-clip-search viz-3d-search');
  searchBox.append(sourceField, userPackNote, foldersField, openRow, ...(packsBox ? [packsBox] : []), searchRow, chips, searchNote, results, savedBox);
  // The settings in four groups, each under a small heading.
  const subhead = (text) => el('p', 'viz-subhead viz-3d-subhead', { role: 'heading', 'aria-level': '4' }, text);
  const subheads = [
    subhead(MODEL3D_TEXT.groupLook), subhead(MODEL3D_TEXT.groupStage), subhead(MODEL3D_TEXT.groupRig), subhead(MODEL3D_TEXT.groupSources),
  ];
  const more = el('div', 'viz-section-more viz-clip-more viz-3d-more');
  more.append(
    now, status,
    subheads[0], styleField.field, danceField.field, morphField.field,
    subheads[1], placementField.field, blendField.field, scale.field, strength.field,
    subheads[2], rigModeField.field, rigEnergyField.field, rigNote,
    subheads[3], pool.field, poolNote, barsField.field, searchBox,
  );
  section.body.append(master.field, hint, more);
  return {
    el,
    section,
    master,
    toggle: master.box,
    hint,
    more,
    now,
    nowHead,
    nowTitle,
    nowSource,
    nowAnimated,
    nextButton,
    saveButton,
    hideButton,
    status,
    styleSelect: styleField.select,
    danceSelect: danceField.select,
    morphSelect: morphField.select,
    placementSelect: placementField.select,
    blendSelect: blendField.select,
    rigModeSelect: rigModeField.select,
    rigEnergySelect: rigEnergyField.select,
    rigNote,
    subheads,
    poolButtons: pool.buttons,
    poolNote,
    barsSelect: barsField.select,
    strengthSlider: strength.input,
    strengthValue: strength.value,
    scaleSlider: scale.input,
    scaleValue: scale.value,
    sourceButtons,
    userPackNote,
    foldersField,
    foldersGroup,
    openButton,
    fileInput,
    openRow,
    searchBox,
    packsButton: packsDrawer?.button || null,
    packsDrawer: packsBox,
    input,
    searchButton,
    chipButtons,
    searchNote,
    results,
    savedBox,
    savedList,
    shownResults: '',
    shownSaved: '',
    shownFolders: '',
  };
}

/** Label for a model card's source (legacy 'pack' cards display as Built-in). */
const sourceLabelOf = (source) => MODEL3D_SOURCE_LABELS[source === 'pack' ? 'builtin' : source] || source;

function row(el, model, index, savedIds, kind) {
  const item = el('div', 'viz-clip-row viz-3d-row', { role: 'listitem' });
  const tag = el('span', 'viz-clip-tag viz-3d-tag', {}, sourceLabelOf(model.source));
  const badge = model.animated === true
    ? el('span', 'viz-clip-tag viz-3d-tag viz-3d-animated', { title: MODEL3D_TEXT.animatedTitle }, MODEL3D_TEXT.animated) : null;
  const folder = model3dFolderOf(model);
  const folderTag = folder
    ? el('span', 'viz-clip-tag viz-3d-tag viz-3d-folder-tag', {
      title: model.source === 'builtin' ? MODEL3D_TEXT.folderBuiltinTagTitle(folder) : MODEL3D_TEXT.folderTagTitle(folder),
    }, formatModel3dFolder(folder)) : null;
  const tags = [tag, ...(folderTag ? [folderTag] : []), ...(badge ? [badge] : [])];
  if (kind === 'result') {
    const title = el('span', 'viz-clip-title', { title: model.title }, model.title);
    const play = el('button', 'viz-btn viz-clip-play viz-3d-play', {
      type: 'button', 'data-act': 'play', 'data-index': String(index), title: MODEL3D_TEXT.playTitle(model.title),
    }, MODEL3D_TEXT.play);
    item.append(title, ...tags, play);
    if (model.source !== 'local') {
      const isSaved = savedIds.has(model.id);
      item.append(el('button', `viz-btn viz-clip-add viz-3d-add${isSaved ? ' viz-clip-added' : ''}`, {
        type: 'button', 'data-act': 'add', 'data-index': String(index), 'aria-pressed': isSaved ? 'true' : 'false',
        title: isSaved ? MODEL3D_TEXT.addedTitle(model.title) : MODEL3D_TEXT.addTitle(model.title),
      }, isSaved ? MODEL3D_TEXT.added : MODEL3D_TEXT.add));
    }
  } else {
    const title = el('button', 'viz-btn viz-clip-saved-play viz-3d-saved-play', {
      type: 'button', 'data-act': 'play-saved', 'data-index': String(index), title: MODEL3D_TEXT.playTitle(model.title),
    }, model.title);
    const remove = el('button', 'viz-btn viz-clip-remove viz-3d-remove', {
      type: 'button', 'data-act': 'remove', 'data-index': String(index), 'aria-label': MODEL3D_TEXT.remove(model.title), title: MODEL3D_TEXT.remove(model.title),
    }, CROSS);
    item.append(title, ...tags, remove);
  }
  return item;
}

/** The Folders pills: All, then each subfolder (`folders`: [{ id, label,
 *  count }]); `current` is pressed. Rebuilt only when they change. */
function showFolders(panel, folders, current) {
  const key = JSON.stringify([current, folders.map((folder) => [folder.id, folder.label, folder.count])]);
  if (key === panel.shownFolders) return;
  panel.shownFolders = key;
  const { el } = panel;
  const pill = (id, text, title) => el('button', 'viz-btn viz-clip-source viz-3d-folder', {
    type: 'button', 'data-3d-folder': id, 'aria-pressed': id === current ? 'true' : 'false', title,
  }, text);
  const total = folders.reduce((sum, folder) => sum + folder.count, 0);
  panel.foldersGroup.replaceChildren(
    pill('', MODEL3D_TEXT.folderAll(total), MODEL3D_TEXT.folderAllTitle),
    ...folders.map((folder) => pill(folder.id, MODEL3D_TEXT.folderPill(folder.label, folder.count), MODEL3D_TEXT.folderPillTitle(folder.label))),
  );
}

/** Shows `view`: { on, style, dance, morph, pool, bars, opacity, scale,
 *  placement, blend, rigMode, rigEnergy, sources, saved, results,
 *  searching, searchNote, active, activeAnimated, status, loadingTitle,
 *  isActiveSaved, userPackTotal, userPackReady, userPackFolder,
 *  userPackFolders }. */
export function showModel3dPanel(panel, view) {
  const { el } = panel;
  panel.toggle.checked = view.on;
  panel.hint.hidden = view.on;
  panel.more.hidden = !view.on;
  panel.styleSelect.value = view.style;
  panel.danceSelect.value = view.dance;
  panel.morphSelect.value = view.morph;
  panel.barsSelect.value = String(view.bars);
  panel.strengthSlider.value = String(view.opacity);
  panel.strengthValue.textContent = `${view.opacity}%`;
  if (view.scale !== undefined) {
    panel.scaleSlider.value = String(view.scale);
    panel.scaleValue.textContent = `${view.scale}%`;
  }
  if (view.placement) panel.placementSelect.value = view.placement;
  if (view.blend) panel.blendSelect.value = view.blend;
  if (view.rigMode) panel.rigModeSelect.value = view.rigMode;
  if (view.rigEnergy) panel.rigEnergySelect.value = view.rigEnergy;
  panel.rigNote.hidden = !(view.on && view.active && !view.activeAnimated);
  const sources = Array.isArray(view.sources) ? view.sources : [];
  panel.userPackNote.hidden = !sources.includes('user-pack');
  const total = view.userPackTotal;
  const packNote = Number.isInteger(total) && total >= 0
    ? MODEL3D_TEXT.userPackCount(total, Math.max(0, Number(view.userPackReady) || 0)) : MODEL3D_TEXT.userPackNote;
  if (panel.userPackNote.textContent !== packNote) panel.userPackNote.textContent = packNote;
  const folders = (sources.includes('user-pack') || sources.includes('builtin')) && Array.isArray(view.userPackFolders)
    ? view.userPackFolders : [];
  panel.foldersField.hidden = folders.length === 0;
  if (folders.length) {
    const current = folders.some((folder) => folder.id === view.userPackFolder) ? view.userPackFolder : '';
    showFolders(panel, folders, current);
  }
  for (const button of panel.sourceButtons) {
    const id = button.getAttribute('data-3d-source');
    const picked = sources.includes(id);
    button.setAttribute('aria-pressed', picked ? 'true' : 'false');
    button.setAttribute('title', picked && sources.length === 1 ? `${sourceTitleOf(id)}. ${MODEL3D_TEXT.sourceLast}` : sourceTitleOf(id));
    if (id === 'user-pack') {
      const pill = MODEL3D_TEXT.userPackPill(total);
      if (button.textContent !== pill) button.textContent = pill;
    } else if (id === 'builtin') {
      const pill = MODEL3D_TEXT.builtinPill(view.builtinTotal);
      if (button.textContent !== pill) button.textContent = pill;
    }
  }
  const savedCount = view.saved.length;
  for (const button of panel.poolButtons) {
    const id = button.getAttribute('data-3d-pool');
    button.setAttribute('aria-pressed', id === view.pool ? 'true' : 'false');
    if (id === 'saved') {
      const label = MODEL3D_TEXT.poolSaved(savedCount);
      if (button.textContent !== label) button.textContent = label;
    }
  }
  panel.poolNote.hidden = !(view.pool === 'saved' && savedCount === 0);
  const active = view.active;
  panel.now.hidden = !view.on;
  panel.nowHead.hidden = !active;
  panel.saveButton.hidden = !active;
  panel.hideButton.hidden = !active;
  if (active) {
    if (panel.nowTitle.textContent !== active.title) {
      panel.nowTitle.textContent = active.title;
      panel.nowTitle.setAttribute('title', active.title);
    }
    panel.nowSource.textContent = sourceLabelOf(active.source);
    panel.nowAnimated.hidden = !view.activeAnimated;
    const local = active.source === 'local';
    panel.saveButton.disabled = local;
    panel.saveButton.textContent = view.isActiveSaved ? STAR_FULL : STAR_EMPTY;
    panel.saveButton.setAttribute('aria-pressed', view.isActiveSaved ? 'true' : 'false');
    const label = local ? MODEL3D_TEXT.saveLocal : (view.isActiveSaved ? MODEL3D_TEXT.unsave : MODEL3D_TEXT.save);
    panel.saveButton.setAttribute('aria-label', label);
    panel.saveButton.setAttribute('title', label);
  }
  let statusText = view.status ? MODEL3D_TEXT.status[view.status] || '' : '';
  if (view.status === 'loading' && view.loadingTitle) statusText = MODEL3D_TEXT.loadingTitle(view.loadingTitle);
  panel.status.hidden = !statusText;
  if (panel.status.textContent !== statusText) panel.status.textContent = statusText;
  const note = view.searching ? MODEL3D_TEXT.searching : (view.searchNote || '');
  panel.searchNote.hidden = !note;
  if (panel.searchNote.textContent !== note) panel.searchNote.textContent = note;
  const savedIds = new Set(view.saved.map((model) => model.id));
  // The first MODEL3D_RESULTS_SHOWN results, then every further My 3D Folder
  // one; each row keeps its index in view.results (Play, + Add).
  const shown = [];
  const most = MODEL3D_RESULTS_SHOWN + MODEL3D_PACK_MAX_MODELS;
  view.results.forEach((model, index) => {
    if (index < MODEL3D_RESULTS_SHOWN || ((model?.source === 'user-pack' || isDownloadedPackModel3d(model)) && shown.length < most)) {
      shown.push(index);
    }
  });
  const resultsKey = JSON.stringify(shown.map((index) => {
    const model = view.results[index];
    return [index, model.id, model.title, savedIds.has(model.id), model.animated === true, model3dFolderOf(model)];
  }));
  if (resultsKey !== panel.shownResults) {
    panel.shownResults = resultsKey;
    panel.results.replaceChildren(...shown.map((index) => row(el, view.results[index], index, savedIds, 'result')));
  }
  panel.results.hidden = shown.length === 0;
  const savedKey = JSON.stringify(view.saved.map((model) => [model.id, model.title, model.animated === true, model3dFolderOf(model)]));
  if (savedKey !== panel.shownSaved) {
    panel.shownSaved = savedKey;
    panel.savedList.replaceChildren(...view.saved.map((model, index) => row(el, model, index, savedIds, 'saved')));
  }
  panel.savedBox.hidden = savedCount === 0;
}

/** The section title's summary: "Off", or "On: <look>" (Shuffle names the
 *  look rolled now). */
export function model3dSummary(on, style, rolledStyle) {
  if (!on) return 'Off';
  const label = (id) => MODEL3D_STYLES[id]?.label || MODEL3D_STYLES.chrome.label;
  return `On: ${style === VISUALIZER_3D_SHUFFLE ? `${MODEL3D_TEXT.shuffle} (${label(rolledStyle)})` : label(style)}`;
}

const indexOf = (node) => Number(node?.getAttribute?.('data-index'));

function actOf(event, attribute = 'data-act') {
  let node = event?.target || null;
  for (let depth = 0; node && depth < 4; depth += 1) {
    if (typeof node.getAttribute?.(attribute) === 'string') return node;
    node = node.parentNode || node.parentElement || null;
  }
  return null;
}

/** Listeners (through `listen`, removed on destroy) calling `handlers`:
 *  on(bool), style(id), dance(id), morph(id), pool(id), bars(n),
 *  opacity(n), scale(n), placement(id), blend(id), rigMode(id),
 *  rigEnergy(id), toggleSource(id), onUserPackFolder(id), open(),
 *  file(File), search(query), next(), save(), hide(), play(index),
 *  add(index), playSaved(index), remove(index). */
export function wireModel3dPanel(panel, listen, handlers) {
  listen(panel.toggle, 'change', () => handlers.on(panel.toggle.checked === true));
  listen(panel.styleSelect, 'change', () => handlers.style(panel.styleSelect.value));
  listen(panel.danceSelect, 'change', () => handlers.dance(panel.danceSelect.value));
  listen(panel.morphSelect, 'change', () => handlers.morph(panel.morphSelect.value));
  for (const button of panel.poolButtons) listen(button, 'click', () => handlers.pool(button.getAttribute('data-3d-pool')));
  listen(panel.barsSelect, 'change', () => handlers.bars(Number(panel.barsSelect.value)));
  // Live while dragging, saved once on release.
  listen(panel.strengthSlider, 'input', () => handlers.opacity(Number(panel.strengthSlider.value), { save: false }));
  listen(panel.strengthSlider, 'change', () => handlers.opacity(Number(panel.strengthSlider.value)));
  if (handlers.scale) {
    listen(panel.scaleSlider, 'input', () => handlers.scale(Number(panel.scaleSlider.value), { save: false }));
    listen(panel.scaleSlider, 'change', () => handlers.scale(Number(panel.scaleSlider.value)));
  }
  for (const [select, name] of [[panel.placementSelect, 'placement'], [panel.blendSelect, 'blend'], [panel.rigModeSelect, 'rigMode'], [panel.rigEnergySelect, 'rigEnergy']]) {
    if (handlers[name]) listen(select, 'change', () => handlers[name](select.value));
  }
  for (const button of panel.sourceButtons) listen(button, 'click', () => handlers.toggleSource(button.getAttribute('data-3d-source')));
  // The Folders pills are rebuilt as folders come and go: one listener on their group.
  listen(panel.foldersGroup, 'click', (event) => {
    const node = actOf(event, 'data-3d-folder');
    if (node && handlers.onUserPackFolder) handlers.onUserPackFolder(node.getAttribute('data-3d-folder'));
  });
  listen(panel.openButton, 'click', () => handlers.open());
  listen(panel.fileInput, 'change', () => {
    const file = panel.fileInput.files?.[0] || null;
    if (file) handlers.file(file);
    try { panel.fileInput.value = ''; } catch (_) {}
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
