/**
 * The Overlays section of the Visualizer panel (moved out of index.js): its
 * controls, how they show the overlays chosen and drawn, and their listeners.
 * It holds no overlay state of its own besides the "only one blended in"
 * note's: index.js passes what is chosen and drawn each time and gets the
 * choices back through the handlers given to wireOverlayPanel.
 */

import {
  OVERLAY_BEND_OFFERED, OVERLAY_BLEND_LABELS, OVERLAY_IDS, OVERLAY_LIVELY_BLENDS, OVERLAY_MASKS, OVERLAY_MASK_LABELS,
  OVERLAY_COMBINED_MAX, isBlendIn, isGpuOverlay, overlayCapsFor, overlayRow, overlayToken, readOverlayToken,
} from './overlay-catalog.js';
import { overlaysMotionApplies } from './overlay-controller.js';
import { OVERLAY_DENSITY_LABELS, OVERLAY_DENSITY_MODES } from './overlay-density.js';
import { isOverlayFavourite, overlayFavouriteLabel, parseOverlayFavourite } from './overlay-favourites.js';
import { OVERLAY_MOTION_MODES, OVERLAY_MOTION_ORDER } from './overlay-motion.js';
import {
  DEFAULT_VISUALIZER_OVERLAY_TIMING, VISUALIZER_OVERLAY_MOTION_SHUFFLE, VISUALIZER_OVERLAY_TIMINGS,
} from '../lib/visualizer-settings.js';

/** The overlay shuffle's Change overlays choices: With the scene, or every N bars. */
export const OVERLAY_TIMING_CHOICES = Object.freeze(
  VISUALIZER_OVERLAY_TIMINGS.map((value) => [value, value === 'scene' ? 'With the scene' : `Every ${value} bars`]),
);

/** The Motion list: Shuffle, then each mode (overlay-motion.js). */
export const OVERLAY_MOTION_CHOICES = Object.freeze([
  [VISUALIZER_OVERLAY_MOTION_SHUFFLE, 'Shuffle'],
  ...OVERLAY_MOTION_ORDER.map((id) => [id, OVERLAY_MOTION_MODES[id].label]),
]);

// Kept ASCII in the source: a star (empty, filled) and the remove cross.
const STAR_EMPTY = String.fromCharCode(0x2606);
const STAR_FULL = String.fromCharCode(0x2605);
const CROSS = String.fromCharCode(0xd7);
/** The overlay shuffle's pools (lib/visualizer-settings.js
 *  VISUALIZER_OVERLAY_POOLS; the stored value keeps its spelling). */
const POOLS = Object.freeze(['all', 'favourites']);

export const OVERLAY_TEXT = Object.freeze({
  loading: 'Loading overlays...',
  failed: 'The overlays could not be loaded.',
  /** Overlays that could not be drawn on this computer. */
  failed1: (names) => `Could not be drawn on this computer: ${names}.`,
  failedOne: 'Could not be drawn on this computer',
  notDrawn: 'This selection is hidden with the current scene or quality.',
  none: 'Overlays: none now',
  noneHere: 'Overlays are drawn plain on top with this scene: blending them in would flicker.',
  noGpuHere: 'GPU shaders are unavailable with this scene.',
  calmHere: 'Grayed blends are not used with this scene: they would flicker.',
  oneBlend: 'Only one canvas overlay can be blended in at a time.',
  cap: (count) => `At most ${count} at once`,
  blend: 'Blend',
  under: 'Under the effects',
  /** Why "Under the effects" is grayed for an overlay that cannot go there. */
  underNone: 'Not available for this overlay.',
  mask: 'Show',
  tint: 'Scene colors',
  bend: 'Bend the scene',
  style: 'Style',
  styleAny: 'Any',
  density: 'Overlay shuffle',
  densityTitle: 'Normal: one to three overlays. Wild: fuller sets with GPU shaders, always blended in, a new set every 8 bars.',
  timing: 'Change overlays',
  timingTitle: 'How often overlay shuffle picks a fresh set (With the scene changes at each scene, or every 8 bars in Wild).',
  save: 'Save this overlay set',
  saved: 'Saved: click to remove this overlay set',
  saveNone: 'No overlays showing to save',
  pool: 'Shuffle from',
  poolAll: 'All',
  poolFavourites: (count) => `Favorites (${count})`,
  poolTitle: 'All overlays, or only the overlay sets you saved',
  poolEmpty: 'No overlay sets saved yet: the shuffle uses All until you save one.',
  favourites: 'Saved overlay sets',
  apply: (label) => `Show ${label}`,
  remove: (label) => `Remove ${label}`,
  motion: 'Motion',
  motionTitle: 'How the overlays move with slow drift: zooms, glides, rolls and bass pushes. Shuffle picks a different one at every new overlay set.',
  /** The Motion's title while no overlay showing can be moved by it (GPU
   *  shaders and overlays anchored to the screen stay put). */
  motionCanvasOnly: 'Applies to canvas overlays',
});

/** An overlay's switch title: its category and cost. */
const itemTitle = (row) => `${row.category}, ${row.cost}${row.source === 'ours' ? ', ours' : ''}`;

/**
 * The rest of the Overlays section, after the switches index.js made
 * (`master`, `shuffleField`, `glowField`, `now`): the line, the note, one
 * blend row per overlay that can be chosen at once and the list by hand.
 * `el`, `checkField` and `selectField` are the panel's own makers. Returns the
 * section's parts; `blendNote` is the note's state (showOverlays).
 */
export function buildOverlayPanel({
  el, checkField, selectField, section, master, shuffleField, glowField, now,
}) {
  // How full the shuffle's sets are (overlay-density.js): Normal or Wild.
  const densityField = el('div', 'viz-field viz-ov-density', {
    role: 'group', 'aria-label': OVERLAY_TEXT.density, title: OVERLAY_TEXT.densityTitle,
  });
  const densityButtons = OVERLAY_DENSITY_MODES.map((id) => el('button', 'viz-seg', {
    type: 'button', 'data-density': id, 'aria-pressed': 'false',
  }, OVERLAY_DENSITY_LABELS[id]));
  const densitySegments = el('div', 'viz-segments');
  densitySegments.append(...densityButtons);
  densityField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, OVERLAY_TEXT.density), densitySegments);
  const timingField = selectField(OVERLAY_TEXT.timing, 'viz-ov-timing', OVERLAY_TIMING_CHOICES);
  timingField.field.setAttribute('title', OVERLAY_TEXT.timingTitle);
  // Saved overlay sets (overlay-favourites.js): the shuffle's pool, the star
  // beside "New overlays now" and the saved sets as chips.
  const poolField = el('div', 'viz-field viz-ov-pool', {
    role: 'group', 'aria-label': OVERLAY_TEXT.pool, title: OVERLAY_TEXT.poolTitle,
  });
  const poolButtons = POOLS.map((id) => el('button', 'viz-seg', {
    type: 'button', 'data-pool': id, 'aria-pressed': 'false',
  }, id === 'all' ? OVERLAY_TEXT.poolAll : OVERLAY_TEXT.poolFavourites(0)));
  const poolSegments = el('div', 'viz-segments');
  poolSegments.append(...poolButtons);
  poolField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, OVERLAY_TEXT.pool), poolSegments);
  const poolNote = el('p', 'viz-fx-note viz-ov-pool-note', { 'aria-live': 'polite' }, OVERLAY_TEXT.poolEmpty);
  poolNote.hidden = true;
  const star = el('button', 'viz-btn viz-ov-star', {
    type: 'button', 'aria-pressed': 'false', 'aria-label': OVERLAY_TEXT.save, title: OVERLAY_TEXT.save,
  }, STAR_EMPTY);
  const nowRow = el('div', 'viz-ov-now-row');
  nowRow.append(now, star);
  const favsEl = el('div', 'viz-ov-favs', { role: 'group', 'aria-label': OVERLAY_TEXT.favourites });
  favsEl.hidden = true;
  const line = el('p', 'viz-fx-line viz-ov-line', { 'aria-live': 'polite' });
  line.hidden = true;
  const note = el('p', 'viz-fx-note viz-ov-note', { 'aria-live': 'polite' });
  note.hidden = true;
  // How each chosen overlay is blended in (one row per chosen overlay: the
  // canvas ones and the GPU shader ones).
  const blendEl = el('div', 'viz-ov-blends', { role: 'group', 'aria-label': 'How overlays blend in' });
  const rows = [];
  for (let index = 0; index < OVERLAY_COMBINED_MAX; index += 1) {
    // A group named by its overlay; each control's name says which overlay
    // it is for too (a screen reader moving from control to control).
    const name = el('span', 'viz-ov-name', { id: `viz-ov-name-${index}` });
    const row = el('div', 'viz-ov-row', { role: 'group', 'aria-labelledby': `viz-ov-name-${index}` });
    const mode = selectField(OVERLAY_TEXT.blend, 'viz-ov-mode', []);
    mode.field.classList.add('viz-ov-mode-field'); // beside the name (its label read, not shown)
    // Under the Blend choice, shown when that choice set another overlay
    // back to plain (setOverlayBlend): only one is blended in at a time.
    const rowNote = el('p', 'viz-ov-blend-note', { 'aria-live': 'polite' }, OVERLAY_TEXT.oneBlend);
    rowNote.hidden = true;
    const under = checkField(OVERLAY_TEXT.under, 'viz-ov-under');
    // Read with the box (and shown on hover) while its overlay cannot go
    // under the effects.
    const underWhy = el('span', 'viz-ov-under-why', { id: `viz-ov-under-why-${index}` }, OVERLAY_TEXT.underNone);
    underWhy.hidden = true;
    under.field.append(underWhy);
    const mask = selectField(OVERLAY_TEXT.mask, 'viz-ov-mask', OVERLAY_MASKS.map((id) => [id, OVERLAY_MASK_LABELS[id]]));
    const tint = checkField(OVERLAY_TEXT.tint, 'viz-ov-tint');
    const bend = checkField(OVERLAY_TEXT.bend, 'viz-ov-bend');
    bend.field.hidden = !OVERLAY_BEND_OFFERED;
    // Only for an overlay with named styles (overlay-catalog.js `styles`).
    const style = selectField(OVERLAY_TEXT.style, 'viz-ov-style', []);
    style.field.hidden = true;
    row.append(name, mode.field, rowNote, style.field, mask.field, under.field, tint.field, bend.field);
    row.hidden = true;
    blendEl.append(row);
    rows.push({
      row, name, mode: mode.select, under: under.box, underField: under.field, mask: mask.select, tint: tint.box, bend: bend.box,
      id: null, modes: '', style: style.select, styleField: style.field, note: rowNote,
    });
  }
  const listEl = el('div', 'viz-fx-list viz-ov-list', { role: 'group', 'aria-label': 'Overlays by hand' });
  const boxes = new Map(); // id -> checkbox
  const fields = new Map(); // id -> its label
  for (const id of OVERLAY_IDS) {
    const row = overlayRow(id);
    const field = el('label', 'viz-fx-item viz-ov-item', { title: itemTitle(row) });
    const box = el('input', 'viz-fx-box viz-ov-box', { type: 'checkbox', 'data-overlay': id });
    field.append(box, el('span', '', {}, row.label));
    listEl.append(field);
    boxes.set(id, box);
    fields.set(id, field);
  }
  // How the sheets move (overlay-motion.js): Shuffle or one mode.
  const motionField = selectField(OVERLAY_TEXT.motion, 'viz-ov-motion', OVERLAY_MOTION_CHOICES);
  motionField.field.setAttribute('title', OVERLAY_TEXT.motionTitle);
  motionField.select.value = 'gentle';
  const more = el('div', 'viz-section-more viz-ov-more');
  more.append(shuffleField.field, densityField, timingField.field, poolField, poolNote, glowField.field, motionField.field, nowRow, favsEl, line, note, blendEl, listEl);
  section.body.append(master.field, more);
  return {
    el,
    section,
    head: section.head,
    body: section.body,
    master,
    shuffleField,
    densityField,
    densityButtons,
    timingField,
    timing: timingField.select,
    glowField,
    motionField: motionField.field,
    motionSelect: motionField.select,
    now,
    star,
    poolField,
    poolButtons,
    poolNote,
    favsEl,
    // The chips' list as last drawn (joined with "|").
    favsShown: null,
    line,
    note,
    blendEl,
    rows,
    listEl,
    boxes,
    fields,
    more,
    // The overlay whose Blend choice last set another one back to plain;
    // its row says why (OVERLAY_TEXT.oneBlend). `for` is null when none;
    // `set` is the overlays and blends (tokens) that change left, null until
    // its row is drawn after it.
    blendNote: { for: null, set: '' },
  };
}

/** The "only one blended in" note goes under overlay `id`'s Blend choice
 *  (null: none). */
export function noteBlendTaken(panel, id) {
  panel.blendNote.for = id;
  panel.blendNote.set = id ? null : '';
}

/** The overlays' switches as set: on, shuffle, density ('normal' | 'wild'),
 *  timing ('scene' | 2 | 4 | 8 | 16 | 32), extra glow, motion (the Motion
 *  chosen; none: as it is). */
export function showOverlaySwitches(panel, {
  on, shuffle, density = 'normal', timing = DEFAULT_VISUALIZER_OVERLAY_TIMING, glow, motion = null,
}) {
  if (panel.motionSelect) {
    if (motion && panel.motionSelect.value !== motion) panel.motionSelect.value = motion;
    panel.motionSelect.disabled = !on;
  }
  panel.master.box.checked = on;
  panel.shuffleField.box.checked = shuffle;
  panel.shuffleField.box.disabled = !on;
  for (const button of panel.densityButtons) {
    button.setAttribute('aria-pressed', button.getAttribute('data-density') === density ? 'true' : 'false');
    button.disabled = !on || !shuffle;
  }
  if (panel.timing) {
    panel.timing.value = String(timing ?? DEFAULT_VISUALIZER_OVERLAY_TIMING);
    panel.timing.disabled = !on || !shuffle;
  }
  for (const button of panel.poolButtons) button.disabled = !on || !shuffle;
  panel.glowField.box.checked = glow;
  panel.glowField.box.disabled = !on;
  panel.now.disabled = !on;
  if (!on && panel.more.contains(panel.more.ownerDocument?.activeElement ?? null)) panel.master.box.focus();
  panel.more.hidden = !on;
}

/**
 * What is on now: the line, the note, the blend rows and the switches.
 * `view`: entry (the scene drawn now), on, chosen and drawn ([{ id, blend }]),
 * loading, failed (ids), most (overlays in the choice at most), scene (a scene
 * is drawn), chain (the effects chain is made), stylePicked (id -> style).
 */
export function renderOverlays(panel, {
  entry, on, chosen, drawn, loading, failed, most, quality, scene, chain, stylePicked, favourites = [], pool = 'all', favouriteItems = chosen,
}) {
  renderOverlayFavourites(panel, {
    on, chosen: favouriteItems, favourites, pool,
  });
  const { el, rows, blendNote } = panel;
  const drawnIds = on ? drawn.map((item) => item.id) : [];
  // Nothing showing the Motion can move (GPU shaders, overlays anchored to
  // the screen): its title says what it applies to.
  const motionTitle = overlaysMotionApplies(on ? drawn : []) ? OVERLAY_TEXT.motionTitle : OVERLAY_TEXT.motionCanvasOnly;
  if (panel.motionField && panel.motionField.getAttribute?.('title') !== motionTitle) panel.motionField.setAttribute?.('title', motionTitle);
  let text = '';
  if (on) {
    if (loading) text = OVERLAY_TEXT.loading;
    else {
      text = drawnIds.length
        ? `Overlays: ${drawn.map((item) => overlayRow(item.id).label + (isBlendIn(item.blend) ? ` (${OVERLAY_BLEND_LABELS[item.blend.mode]})` : '')).join(', ')}`
        : OVERLAY_TEXT.none;
    }
  }
  if (panel.line.textContent !== text) panel.line.textContent = text;
  panel.line.hidden = !text;
  const sceneNotes = [];
  if (on && chosen.length && entry?.fxNone) {
    if (chosen.some((item) => !isGpuOverlay(item.id))) sceneNotes.push(OVERLAY_TEXT.noneHere);
    if (chosen.some((item) => isGpuOverlay(item.id))) sceneNotes.push(OVERLAY_TEXT.noGpuHere);
  } else if (on && chosen.length && entry?.fxCalm) sceneNotes.push(OVERLAY_TEXT.calmHere);
  const failedChosen = chosen.filter((item) => failed.includes(item.id)).map((item) => overlayRow(item.id).label);
  const failedNote = failedChosen.length ? OVERLAY_TEXT.failed1(failedChosen.join(', ')) : '';
  // The canvas blend limit is described in the row
  // where the choice is made (blendNote), not here.
  const note = [...sceneNotes, failedNote].filter(Boolean).join(' ');
  if (panel.note.textContent !== note) panel.note.textContent = note;
  panel.note.hidden = !note;
  const chosenIds = chosen.map((item) => item.id);
  // One that could not be drawn here holds no slot: the cap counts the others.
  const usable = chosenIds.filter((id) => !failed.includes(id));
  const gpuCount = usable.filter(isGpuOverlay).length;
  const caps = overlayCapsFor(most, quality);
  for (const [id, box] of panel.boxes) {
    const brokenHere = failed.includes(id);
    const picked = chosenIds.includes(id) && !brokenHere;
    box.checked = picked;
    const gpu = isGpuOverlay(id);
    const full = usable.length >= caps.total || (gpu ? gpuCount >= caps.gpu : usable.length - gpuCount >= caps.canvas);
    box.disabled = !on || brokenHere || (!picked && (full || (gpu && !chain)));
    const field = panel.fields.get(id);
    const unavailable = brokenHere || (on && picked && !drawnIds.includes(id) && scene);
    if (picked && unavailable) box.setAttribute('aria-description', OVERLAY_TEXT.notDrawn);
    else box.removeAttribute('aria-description');
    if (unavailable) field.classList.add('viz-fx-unavailable'); else field.classList.remove('viz-fx-unavailable');
    field.title = brokenHere ? OVERLAY_TEXT.failedOne : itemTitle(overlayRow(id));
  }
  panel.listEl.title = OVERLAY_TEXT.cap(most);
  // One row per chosen overlay: its blend-in (the choice, not the drawn
  // one; what this scene leaves out is greyed).
  // The note describes the change that made it: any later change of the
  // overlays or of a blend (one removed, a shuffle, a favorite recalled,
  // new overlays now, another blend choice) takes it away.
  if (blendNote.for) {
    const set = on ? chosen.map(overlayToken).join(',') : '';
    if (blendNote.set === null && on) blendNote.set = set;
    if (set !== blendNote.set || !(on && chosenIds.includes(blendNote.for))) {
      blendNote.for = null;
      blendNote.set = '';
    }
  }
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const item = on ? chosen[index] : null;
    row.row.hidden = !item;
    row.note.hidden = !item || item.id !== blendNote.for;
    if (!item) { row.id = null; continue; }
    const def = overlayRow(item.id);
    if (row.id !== item.id) {
      row.id = item.id;
      row.name.textContent = def.label;
      row.mode.setAttribute('aria-label', `${OVERLAY_TEXT.blend}: ${def.label}`);
      row.mask.setAttribute('aria-label', `${OVERLAY_TEXT.mask}: ${def.label}`);
      row.under.setAttribute('aria-label', `${OVERLAY_TEXT.under}: ${def.label}`);
      row.tint.setAttribute('aria-label', `${OVERLAY_TEXT.tint}: ${def.label}`);
      row.bend.setAttribute('aria-label', `${OVERLAY_TEXT.bend}: ${def.label}`);
      row.style.setAttribute('aria-label', `${OVERLAY_TEXT.style}: ${def.label}`);
      const styles = def.styles || [];
      row.styleField.hidden = !styles.length;
      row.style.replaceChildren(
        Object.assign(el('option', '', {}, OVERLAY_TEXT.styleAny), { value: 'any' }),
        ...styles.map((name, at) => Object.assign(el('option', '', {}, name), { value: String(at) })),
      );
      row.mode.replaceChildren(...def.blends.map((mode) => Object.assign(el('option', '', {}, OVERLAY_BLEND_LABELS[mode]), { value: mode })));
    }
    const plainOnly = Boolean(entry?.fxNone) || Boolean(entry?.fxCalm && def.calmPlain) || def.blends.length < 2;
    row.mode.value = item.blend.mode;
    row.mode.disabled = plainOnly;
    for (const option of row.mode.children || []) {
      option.disabled = Boolean(entry?.fxCalm) && OVERLAY_LIVELY_BLENDS.has(option.value);
    }
    row.under.checked = item.blend.under;
    row.under.disabled = !def.under || Boolean(entry?.fxNone) || Boolean(entry?.fxCalm && def.calmPlain) || !chain;
    // An overlay that cannot go under the effects says so (OVERLAY_TEXT.underNone).
    row.underField.title = def.under ? '' : OVERLAY_TEXT.underNone;
    row.under.title = row.underField.title;
    if (def.under) row.under.removeAttribute('aria-describedby');
    else row.under.setAttribute('aria-describedby', `viz-ov-under-why-${index}`);
    row.mask.value = item.blend.mask;
    row.mask.disabled = plainOnly || Boolean(entry?.fxCalm);
    row.tint.checked = item.blend.tint;
    row.tint.disabled = plainOnly;
    row.bend.checked = item.blend.bend;
    row.bend.disabled = plainOnly || Boolean(entry?.fxCalm);
    row.style.value = stylePicked.has(item.id) ? String(stylePicked.get(item.id)) : 'any';
  }
}

/**
 * The saved overlay sets' controls: the star (pressed when the set chosen is
 * saved; greyed with none), the pool ("Favorites (n)"; the note when it is
 * chosen with none saved) and one chip per saved set (only with one saved).
 * `favourites`: the saved strings; `pool`: 'all' | 'favourites'.
 */
export function renderOverlayFavourites(panel, {
  on, chosen, favourites, pool,
}) {
  const list = Array.isArray(favourites) ? favourites : [];
  const starred = on && chosen.length > 0 && isOverlayFavourite(list, chosen);
  panel.star.disabled = !on || !chosen.length;
  panel.star.setAttribute('aria-pressed', starred ? 'true' : 'false');
  panel.star.textContent = starred ? STAR_FULL : STAR_EMPTY;
  const title = !chosen.length ? OVERLAY_TEXT.saveNone : (starred ? OVERLAY_TEXT.saved : OVERLAY_TEXT.save);
  panel.star.title = title;
  if (starred) panel.star.classList.add('viz-ov-starred'); else panel.star.classList.remove('viz-ov-starred');
  const shuffling = on && panel.shuffleField.box.checked;
  for (const button of panel.poolButtons) {
    const id = button.getAttribute('data-pool');
    button.setAttribute('aria-pressed', id === pool ? 'true' : 'false');
    button.disabled = !shuffling;
    if (id === 'favourites') button.textContent = OVERLAY_TEXT.poolFavourites(list.length);
  }
  panel.poolNote.hidden = !(on && pool === 'favourites' && !list.length);
  const shown = list.join('|');
  if (panel.favsShown === shown) {
    panel.favsEl.hidden = !on || !list.length;
    return;
  }
  panel.favsShown = shown;
  const { el } = panel;
  const focused = panel.favsEl.ownerDocument?.activeElement;
  const previous = Array.from(panel.favsEl.children);
  const focusIndex = previous.findIndex((chip) => chip.contains(focused));
  const action = focused?.getAttribute('data-action');
  const chips = list.map((entry) => {
    const label = overlayFavouriteLabel(entry);
    const chip = el('span', 'viz-ov-chip');
    const apply = el('button', 'viz-ov-chip-apply', {
      type: 'button', 'data-favourite': entry, 'data-action': 'apply', title: OVERLAY_TEXT.apply(label),
    }, label);
    apply.disabled = !parseOverlayFavourite(entry)?.tokens.some((token) => {
      const item = readOverlayToken(token);
      return Boolean(item && overlayRow(item.id));
    });
    const remove = el('button', 'viz-ov-chip-remove', {
      type: 'button', 'data-favourite': entry, 'data-action': 'remove', 'aria-label': OVERLAY_TEXT.remove(label), title: OVERLAY_TEXT.remove(label),
    }, CROSS);
    chip.append(apply, remove);
    return chip;
  });
  panel.favsEl.replaceChildren(...chips);
  panel.favsEl.hidden = !on || !list.length;
  if (focusIndex >= 0) {
    const same = list.indexOf(focused.getAttribute('data-favourite'));
    const target = on && chips[same >= 0 ? same : Math.min(focusIndex, chips.length - 1)]?.children[action === 'remove' ? 1 : 0];
    const fallback = on ? (panel.star.disabled ? panel.now : panel.star) : panel.master.box;
    (target && !target.disabled ? target : fallback).focus();
  }
}

/**
 * The section's listeners, through `listen` (removed on destroy): `on` has
 * master(checked), shuffle(checked), density(id), glow(checked), now(),
 * toggle(id, checked), blend(id, blend) and style(id, value); for the saved
 * sets star(), pool(id), applyFavourite(entry) and removeFavourite(entry);
 * motion(id) for the Motion list.
 */
export function wireOverlayPanel(panel, listen, on) {
  listen(panel.master.box, 'change', () => on.master(panel.master.box.checked));
  if (panel.motionSelect) listen(panel.motionSelect, 'change', () => on.motion?.(panel.motionSelect.value));
  listen(panel.shuffleField.box, 'change', () => {
    on.shuffle(panel.shuffleField.box.checked);
    // The density and timing are the shuffle's: grayed with it.
    const locked = !panel.master.box.checked || !panel.shuffleField.box.checked;
    for (const button of [...panel.densityButtons, ...panel.poolButtons]) button.disabled = locked;
    if (panel.timing) panel.timing.disabled = locked;
  });
  for (const button of panel.densityButtons) {
    listen(button, 'click', () => on.density?.(button.getAttribute('data-density')));
  }
  if (panel.timing) listen(panel.timing, 'change', () => on.timing?.(panel.timing.value));
  for (const button of panel.poolButtons) {
    listen(button, 'click', () => on.pool?.(button.getAttribute('data-pool')));
  }
  listen(panel.star, 'click', () => on.star?.());
  listen(panel.favsEl, 'click', (event) => {
    const target = event.target.closest?.('button[data-favourite]') || event.target;
    const entry = target.getAttribute?.('data-favourite');
    if (!entry || target.disabled || !panel.favsEl.contains(target)) return;
    if (target.getAttribute('data-action') === 'remove') on.removeFavourite?.(entry);
    else on.applyFavourite?.(entry);
  });
  listen(panel.glowField.box, 'change', () => on.glow(panel.glowField.box.checked));
  listen(panel.now, 'click', () => on.now());
  for (const [id, box] of panel.boxes) listen(box, 'change', () => on.toggle(id, box.checked));
  for (const row of panel.rows) {
    const changed = () => {
      if (!row.id) return;
      on.blend(row.id, {
        mode: row.mode.value, under: row.under.checked, mask: row.mask.value, tint: row.tint.checked, bend: row.bend.checked,
      });
    };
    for (const node of [row.mode, row.mask]) listen(node, 'change', changed);
    listen(row.style, 'change', () => { if (row.id) on.style(row.id, row.style.value); });
    for (const node of [row.under, row.tint, row.bend]) listen(node, 'change', changed);
  }
}

/** The section's controls as the tab's test hooks name them. */
export function overlayControls(panel) {
  return {
    overlaysMore: panel.more,
    overlaysHead: panel.head,
    overlaysBody: panel.body,
    overlaysToggle: panel.master.box,
    overlaysShuffle: panel.shuffleField.box,
    overlaysDensity: panel.densityField,
    overlaysDensityButtons: panel.densityButtons,
    overlaysTiming: panel.timing,
    overlaysGlow: panel.glowField.box,
    overlaysMotion: panel.motionSelect,
    overlaysNow: panel.now,
    overlaysStar: panel.star,
    overlaysPool: panel.poolField,
    overlaysPoolButtons: panel.poolButtons,
    overlaysPoolNote: panel.poolNote,
    overlaysFavourites: panel.favsEl,
    overlaysLine: panel.line,
    overlaysList: panel.listEl,
  };
}
