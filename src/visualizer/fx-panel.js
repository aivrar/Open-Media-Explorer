/**
 * The Effects section of the Visualizer panel (moved out of index.js): its
 * controls, how they show the effects chosen and drawn, and their listeners.
 * It holds no effect state of its own: index.js passes what is chosen and
 * drawn each time and gets the choices back through the handlers given to
 * wireFxPanel.
 */

import { FX_LIVELY, fxClash, fxClashedFor, fxDrawnFor } from './fx-catalog.js';
import { VISUALIZER_FX_INTENSITIES, VISUALIZER_FX_POOLS, VISUALIZER_FX_TIMINGS } from '../lib/visualizer-settings.js';
import { fxFavouriteLabel, isFxFavourite, parseFxFavourite } from './fx-favourites.js';
import { FX_DENSITY_LABELS, FX_DENSITY_MODES } from './fx-density.js';

// Kept ASCII in the source: a star (empty, filled) and the remove cross.
const STAR_EMPTY = String.fromCharCode(0x2606);
const STAR_FULL = String.fromCharCode(0x2605);
const CROSS = String.fromCharCode(0xd7);

/** Post effect choices as the panel names them. */
export const FX_INTENSITY_CHOICES = Object.freeze(VISUALIZER_FX_INTENSITIES.map((id) => [id, id[0].toUpperCase() + id.slice(1)]));
export const FX_TIMING_CHOICES = Object.freeze(VISUALIZER_FX_TIMINGS.map((value) => [value, value === 'scene' ? 'With the scene' : `Every ${value} bars`]));
export const FX_TEXT = Object.freeze({
  loading: 'Loading effects...',
  failed: 'The effects could not be loaded.',
  none: 'Effects: none now',
  /** A calm scene (scenes.js fxCalm) and one with none (fxNone). */
  calmHere: 'Grayed effects are not shown with this scene: it would flicker.',
  notHere: 'Not shown with this scene: it would flicker',
  noneHere: 'No effects are shown with this scene: it would flicker.',
  /** One of a pair never drawn together (fx-catalog.js FX_CLASHES). */
  pairHere: 'Grayed effects are not shown together with another one chosen: they would flicker.',
  notWith: (name) => `Not shown together with ${name}: they would flicker`,
  /** Effects whose programs did not compile on this computer. */
  failed1: (names) => `Could not be drawn on this computer: ${names}.`,
  failedOne: 'Could not be drawn on this computer',
  cap: (count) => `At most ${count} at once`,
  /** Saved effect sets (fx-favourites.js). */
  save: 'Save this effect set',
  saved: 'Saved: click to remove this effect set',
  saveNone: 'No effects showing to save',
  pool: 'Shuffle from',
  poolAll: 'All',
  poolFavourites: (count) => `Favorites (${count})`,
  poolTitle: 'All effects, or only the effect sets you saved',
  poolEmpty: 'No effect sets saved yet: the shuffle uses All until you save one.',
  favourites: 'Saved effect sets',
  apply: (label) => `Show ${label}`,
  remove: (label) => `Remove ${label}`,
  /** How full the shuffle's sets are (fx-density.js). */
  density: 'Effect shuffle',
  densityTitle: 'Normal: one effect up to the Strength\'s count. Wild: always three effects, heavier combinations, a new set every 8 bars.',
  /** "Same effects, new settings" (fx-shuffle.js rerollValues). */
  reroll: 'New settings',
  rerollTitle: 'Keep these effects, roll new settings',
  rerollNone: 'No effects showing to roll new settings for',
});

/**
 * The rest of the Effects section, after the button index.js made (`now`,
 * "New effects now"): the switches, the line, the note and the list by hand
 * (one switch per effect, added by addFxSwitches once the library has
 * loaded). `el`, `checkField` and `selectField` are the panel's own makers.
 * The switch is always there; the rest only while effects are on.
 */
export function buildFxPanel({
  el, checkField, selectField, section, now,
}) {
  const master = checkField('Effects on', 'viz-fx-on');
  const shuffleField = checkField('Shuffle effects', 'viz-fx-shuffle');
  const timingField = selectField('Change effects', 'viz-fx-timing', FX_TIMING_CHOICES);
  const intensityField = selectField('Strength', 'viz-fx-intensity', FX_INTENSITY_CHOICES);
  const flashField = checkField('Beat flash (limited)', 'viz-fx-flash');
  // How full the shuffle's sets are (fx-density.js): Normal or Wild, as the
  // overlays' (overlay-panel.js).
  const densityField = el('div', 'viz-field viz-fx-density', {
    role: 'group', 'aria-label': FX_TEXT.density, title: FX_TEXT.densityTitle,
  });
  const densityButtons = FX_DENSITY_MODES.map((id) => el('button', 'viz-seg', {
    type: 'button', 'data-density': id, 'aria-pressed': 'false',
  }, FX_DENSITY_LABELS[id]));
  const densitySegments = el('div', 'viz-segments');
  densitySegments.append(...densityButtons);
  densityField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, FX_TEXT.density), densitySegments);
  // Saved effect sets: the shuffle's pool, the star beside "New effects now"
  // and the saved sets as chips.
  const poolField = el('div', 'viz-field viz-fx-pool', {
    role: 'group', 'aria-label': FX_TEXT.pool, title: FX_TEXT.poolTitle,
  });
  const poolButtons = VISUALIZER_FX_POOLS.map((id) => el('button', 'viz-seg', {
    type: 'button', 'data-pool': id, 'aria-pressed': 'false',
  }, id === 'all' ? FX_TEXT.poolAll : FX_TEXT.poolFavourites(0)));
  const poolSegments = el('div', 'viz-segments');
  poolSegments.append(...poolButtons);
  poolField.append(el('span', 'viz-label', { 'aria-hidden': 'true' }, FX_TEXT.pool), poolSegments);
  const poolNote = el('p', 'viz-fx-note viz-fx-pool-note', { 'aria-live': 'polite' }, FX_TEXT.poolEmpty);
  poolNote.hidden = true;
  const star = el('button', 'viz-btn viz-fx-star', {
    type: 'button', 'aria-pressed': 'false', 'aria-label': FX_TEXT.save, title: FX_TEXT.save,
  }, STAR_EMPTY);
  // "Same effects, new settings", beside "New effects now".
  const reroll = el('button', 'viz-btn viz-fx-reroll', {
    type: 'button', title: FX_TEXT.rerollTitle,
  }, FX_TEXT.reroll);
  const nowRow = el('div', 'viz-fx-now-row');
  nowRow.append(now, reroll, star);
  const favsEl = el('div', 'viz-fx-favs', { role: 'group', 'aria-label': FX_TEXT.favourites });
  favsEl.hidden = true;
  const line = el('p', 'viz-fx-line', { 'aria-live': 'polite' });
  line.hidden = true;
  const note = el('p', 'viz-fx-note', { 'aria-live': 'polite' });
  note.hidden = true;
  // One switch per effect: filled in when the library has loaded.
  const listEl = el('div', 'viz-fx-list', { role: 'group', 'aria-label': 'Effects by hand' });
  const boxes = new Map(); // id -> checkbox
  const fields = new Map(); // id -> its label
  const more = el('div', 'viz-section-more viz-fx-more');
  more.append(shuffleField.field, densityField, poolField, poolNote, nowRow, favsEl, timingField.field, intensityField.field, flashField.field, line, note, listEl);
  section.body.append(master.field, more);
  return {
    el, section, master, shuffleField, now, timingField, intensityField, flashField, line, note, listEl, boxes, fields, more,
    star, poolField, poolButtons, poolNote, favsEl, favsShown: null, densityField, densityButtons, reroll,
  };
}

/** One switch per effect of the catalog `items`, each heard through
 *  `listen` (removed on destroy): `onToggle(id, checked)`. */
export function addFxSwitches(panel, items, listen, onToggle) {
  const { el } = panel;
  for (const fx of items) {
    const field = el('label', 'viz-fx-item', { title: `${fx.category}, ${fx.cost}` });
    const box = el('input', 'viz-fx-box', { type: 'checkbox', 'data-fx': fx.id });
    field.append(box, el('span', '', {}, fx.label));
    panel.listEl.append(field);
    panel.boxes.set(fx.id, box);
    panel.fields.set(fx.id, field);
    listen(box, 'change', () => onToggle(fx.id, box.checked));
  }
}

/** The effects' settings as the panel shows them: on, shuffle, timing,
 *  intensity, flash, density ('normal' | 'wild': greyed unless effects and
 *  their shuffle are on). */
export function showFxSwitches(panel, {
  on, shuffle, timing, intensity, flash, density = 'normal',
}) {
  panel.master.box.checked = on;
  panel.shuffleField.box.checked = shuffle;
  panel.timingField.select.value = String(timing);
  panel.intensityField.select.value = intensity;
  panel.flashField.box.checked = flash;
  for (const node of [panel.shuffleField.box, panel.intensityField.select, panel.flashField.box]) node.disabled = !on;
  panel.timingField.select.disabled = !on || !shuffle;
  for (const button of panel.densityButtons) {
    button.setAttribute('aria-pressed', button.getAttribute('data-density') === density ? 'true' : 'false');
    button.disabled = !on || !shuffle;
  }
  if (!on && panel.more.contains(panel.more.ownerDocument?.activeElement ?? null)) panel.master.box.focus();
  panel.more.hidden = !on;
}

/**
 * What is on now: the line and the list's switches. `view`: on, chosen (the
 * ids chosen), drawn (the ids drawn), failed (ids whose programs failed),
 * items (the catalog, null while loading), byId, loadFailed (the library),
 * entry (the scene drawn now), most (effects in the choice at most) and
 * capped (chosen ones the step-down's cap leaves out).
 */
export function renderFx(panel, {
  on, chosen, drawn: drawnNow, failed: failedNow, items, byId, loadFailed, loading = false, entry, most, capped,
}) {
  const ids = chosen;
  const drawn = on ? drawnNow : [];
  let text = '';
  if (on) {
    if (loadFailed) text = FX_TEXT.failed;
    else if (!items) text = loading ? FX_TEXT.loading : '';
    else text = drawn.length ? `Effects: ${drawn.map((id) => byId.get(id)?.label || id).join(', ')}` : FX_TEXT.none;
  }
  if (panel.line.textContent !== text) panel.line.textContent = text;
  panel.line.hidden = !text;
  // The scene drawn now may not allow some (scenes.js fxCalm, fxNone): they
  // stay chosen, look unavailable, and come back on a scene that allows them.
  const failed = on ? failedNow : [];
  const sceneNote = on && items ? (entry?.fxNone ? FX_TEXT.noneHere : (entry?.fxCalm || entry?.fxLeftOut?.length ? FX_TEXT.calmHere : '')) : '';
  const failedNote = failed.length ? FX_TEXT.failed1(failed.map((id) => byId?.get(id)?.label || id).join(', ')) : '';
  // Chosen with one it is never drawn with (FX_CLASHES): the later in the
  // chain stays chosen and is not drawn (fxDrawnFor), on any scene.
  const paired = on && items ? fxClashedFor(entry, ids.filter((id) => !failed.includes(id))) : [];
  const note = [sceneNote, paired.length ? FX_TEXT.pairHere : '', failedNote].filter(Boolean).join(' ');
  if (panel.note.textContent !== note) panel.note.textContent = note;
  panel.note.hidden = !note;
  // An effect that failed here holds no slot: the cap counts the others.
  const usable = ids.filter((id) => !failed.includes(id));
  const allowed = fxDrawnFor(entry, usable);
  for (const [id, box] of panel.boxes) {
    const broken = failed.includes(id);
    const picked = ids.includes(id) && !broken;
    box.checked = picked;
    box.disabled = !on || !items || broken || (!picked && usable.length >= most);
    // Left out by the step-down's cap: still chosen, not drawn here now.
    const pairedOut = paired.includes(id);
    const unavailable = broken || (on && picked && capped.includes(id)) || pairedOut
      || (Boolean(sceneNote) && (Boolean(entry?.fxNone) || (entry?.fxCalm && FX_LIVELY.has(id)) || Boolean(entry?.fxLeftOut?.includes(id)) || (picked && !allowed.includes(id))));
    const field = panel.fields.get(id);
    if (field) {
      if (unavailable) field.classList.add('viz-fx-unavailable'); else field.classList.remove('viz-fx-unavailable');
      const fx = byId.get(id);
      const partner = pairedOut ? ids.find((other) => other !== id && fxClash(other, id) && !paired.includes(other)) : null;
      const description = broken ? FX_TEXT.failedOne
        : (partner ? FX_TEXT.notWith(byId.get(partner)?.label || partner)
          : (capped.includes(id) ? 'Temporarily held back by the performance limit' : (unavailable ? FX_TEXT.notHere : '')));
      if (description) box.setAttribute('aria-description', description);
      else box.removeAttribute('aria-description');
      field.title = description || [fx.category, fx.cost].join(', ');
    }
  }
  panel.listEl.title = FX_TEXT.cap(most);
}

/**
 * The saved effect sets' controls: the star (pressed when the set chosen is
 * saved; greyed with none), the pool ("Favorites (n)"; the note when it is
 * chosen with none saved) and one chip per saved set (only with one saved).
 * `chosen`: the ids chosen; `favourites`: the saved strings; `pool`: 'all' |
 * 'favourites'.
 */
export function renderFxFavourites(panel, {
  on, chosen, shown = chosen, favourites, pool, ready = true, byId, canRoll = true,
}) {
  const list = Array.isArray(favourites) ? favourites : [];
  const starred = on && shown.length > 0 && isFxFavourite(list, shown);
  const active = panel.star.ownerDocument?.activeElement;
  panel.now.disabled = !on || !ready || !canRoll;
  if (active === panel.now && panel.now.disabled) panel.master.box.focus();
  const nowOrMaster = () => (panel.now.disabled ? panel.master.box : panel.now).focus();
  if (on && ((active === panel.star && !shown.length) || (active === panel.reroll && !chosen.length))) nowOrMaster();
  panel.star.disabled = !on || !shown.length;
  panel.star.setAttribute('aria-pressed', starred ? 'true' : 'false');
  panel.star.textContent = starred ? STAR_FULL : STAR_EMPTY;
  panel.star.title = !shown.length ? FX_TEXT.saveNone : (starred ? FX_TEXT.saved : FX_TEXT.save);
  if (starred) panel.star.classList.add('viz-fx-starred'); else panel.star.classList.remove('viz-fx-starred');
  // "New settings" follows the latest choice, including changes waiting for the picture.
  panel.reroll.disabled = !on || !chosen.length;
  panel.reroll.title = chosen.length ? FX_TEXT.rerollTitle : FX_TEXT.rerollNone;
  const shuffling = on && panel.shuffleField.box.checked;
  for (const button of panel.poolButtons) {
    const id = button.getAttribute('data-pool');
    button.setAttribute('aria-pressed', id === pool ? 'true' : 'false');
    button.disabled = !shuffling;
    if (id === 'favourites') button.textContent = FX_TEXT.poolFavourites(list.length);
  }
  panel.poolNote.hidden = !(on && pool === 'favourites' && !list.length);
  const signature = list.join('|');
  if (panel.favsShown === signature && panel.favsReady === ready) {
    panel.favsEl.hidden = !on || !list.length;
    return;
  }
  panel.favsShown = signature;
  panel.favsReady = ready;
  const { el } = panel;
  const focused = panel.favsEl.ownerDocument?.activeElement;
  const previous = Array.from(panel.favsEl.children);
  const focusIndex = previous.findIndex((chip) => chip.contains(focused));
  const action = focused?.getAttribute('data-action');
  const chips = list.map((entry) => {
    const label = fxFavouriteLabel(entry);
    const chip = el('span', 'viz-fx-chip');
    const apply = el('button', 'viz-fx-chip-apply', {
      type: 'button', 'data-favourite': entry, 'data-action': 'apply',
    }, label);
    apply.title = FX_TEXT.apply(label);
    apply.disabled = !ready || Boolean(byId && !parseFxFavourite(entry)?.ids.some((id) => byId.has(id)));
    const remove = el('button', 'viz-fx-chip-remove', {
      type: 'button', 'data-favourite': entry, 'data-action': 'remove', 'aria-label': FX_TEXT.remove(label), title: FX_TEXT.remove(label),
    }, CROSS);
    chip.append(apply, remove);
    return chip;
  });
  panel.favsEl.replaceChildren(...chips);
  panel.favsEl.hidden = !on || !list.length;
  if (focusIndex >= 0) {
    const same = list.indexOf(focused.getAttribute('data-favourite'));
    const target = on && chips[same >= 0 ? same : Math.min(focusIndex, chips.length - 1)]?.children[action === 'remove' ? 1 : 0];
    if (target && !target.disabled) target.focus();
    else if (on && !panel.star.disabled) panel.star.focus();
    else nowOrMaster();
  }
}

/**
 * The section's listeners, through `listen` (removed on destroy): `on` has
 * master(checked), shuffle(checked), now(), timing(value), intensity(value)
 * and flash(checked); for the saved sets star(), pool(id),
 * applyFavourite(entry) and removeFavourite(entry); density(id) and
 * reroll() ("New settings"). (The switches by hand: addFxSwitches.)
 */
export function wireFxPanel(panel, listen, on) {
  listen(panel.master.box, 'change', () => on.master(panel.master.box.checked));
  listen(panel.shuffleField.box, 'change', () => {
    on.shuffle(panel.shuffleField.box.checked);
    // The pool, timing and density are the shuffle's: grayed with it.
    const shuffleOff = !panel.master.box.checked || !panel.shuffleField.box.checked;
    panel.timingField.select.disabled = shuffleOff;
    for (const button of [...panel.densityButtons, ...panel.poolButtons]) button.disabled = shuffleOff;
  });
  for (const button of panel.densityButtons) {
    listen(button, 'click', () => on.density?.(button.getAttribute('data-density')));
  }
  listen(panel.reroll, 'click', () => on.reroll?.());
  for (const button of panel.poolButtons) listen(button, 'click', () => on.pool?.(button.getAttribute('data-pool')));
  listen(panel.star, 'click', () => on.star?.());
  listen(panel.favsEl, 'click', (event) => {
    const target = event.target.closest?.('button[data-favourite]') || event.target;
    const entry = target.getAttribute?.('data-favourite');
    if (!entry || target.disabled || !panel.favsEl.contains(target)) return;
    if (target.getAttribute('data-action') === 'remove') on.removeFavourite?.(entry);
    else on.applyFavourite?.(entry);
  });
  listen(panel.now, 'click', () => on.now());
  listen(panel.timingField.select, 'change', () => on.timing(panel.timingField.select.value));
  listen(panel.intensityField.select, 'change', () => on.intensity(panel.intensityField.select.value));
  listen(panel.flashField.box, 'change', () => on.flash(panel.flashField.box.checked));
}
