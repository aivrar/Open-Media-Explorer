import { getState, saveSettings } from '../state.js';
import { isTabShown } from '../top-tabs.js';
import {
  PROCESSOR_LIMIT_MAX, PROCESSOR_LIMIT_MIN, normalizeProcessorLimit, normalizeProcessorUse, processorBudget,
} from '../processor-budget.js';

/** The line under "Processor use". */
export const PROCESSOR_USE_HINT = 'Low keeps the app easy on the computer and is the default. Balanced and '
  + 'High let the Visualizer use more of the processor, up to the limit below; a picture drawn without a '
  + 'graphics card starts at Low quality, or at the quality chosen when the level is Balanced or High. '
  + 'With a graphics card the Visualizer usually needs only a small share of the processor, so the limit matters most on computers without one or with few cores.';
/** Said in place of the limit's hint for a moment when a typed limit was
 *  out of range and corrected. */
export const PROCESSOR_LIMIT_RANGE_TEXT = `The limit is from ${PROCESSOR_LIMIT_MIN}% to ${PROCESSOR_LIMIT_MAX}%.`;
export const PROCESSOR_LIMIT_NOTE_MS = 5_000;
export const PROCESSOR_LIMIT_HINTS = Object.freeze({
  light: 'Used at Balanced and High. Low steers by smoothness only, as always.',
  balanced: 'The app steers the Visualizer to stay under this share; it is a target, not a hard cap.',
  high: 'The app steers the Visualizer to stay under this share; it is a target, not a hard cap. '
    + 'High can make the fans louder and the battery last less.',
});

/** Wire the Processor use choice and its limit. */
export function bindProcessorUse(root, settings, {
  save = saveSettings, openAbout = openProcessorAbout,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (handle) => clearTimeout(handle),
} = {}) {
  const levelSel = root.querySelector('select[data-field="processorUse"]');
  const limitInput = root.querySelector('input[data-field="processorLimit"]');
  const limitHint = root.querySelector('[data-processor-limit-hint]');
  // The range, said in the hint's place (the hint keeps its room, hidden,
  // so nothing below moves) for a moment after a typed value was corrected.
  const limitHints = root.querySelector('[data-processor-limit-hints]');
  const limitNote = root.querySelector('[data-processor-limit-note]');
  let noteTimer = null;
  const endNote = () => {
    if (noteTimer !== null) clearTimer(noteTimer);
    noteTimer = null;
    limitHints?.classList?.remove('is-noting');
    if (limitNote) limitNote.textContent = '';
  };
  const sayRange = () => {
    if (!limitNote) return;
    if (noteTimer !== null) clearTimer(noteTimer);
    limitHints?.classList?.add('is-noting');
    limitNote.textContent = PROCESSOR_LIMIT_RANGE_TEXT;
    noteTimer = setTimer(() => { noteTimer = null; endNote(); }, PROCESSOR_LIMIT_NOTE_MS);
  };
  if (!levelSel || !limitInput) return;
  let current = { processorUse: normalizeProcessorUse(settings?.processorUse),
    processorLimit: normalizeProcessorLimit(settings?.processorLimit) };
  const show = () => {
    const budget = processorBudget(current);
    levelSel.value = budget.level;
    limitInput.value = String(budget.limit);
    limitInput.disabled = !budget.readsUse;
    if (limitHint) limitHint.textContent = PROCESSOR_LIMIT_HINTS[budget.level];
  };
  show();
  levelSel.addEventListener('change', () => {
    // A new level starts at its own preset limit.
    current = { processorUse: normalizeProcessorUse(levelSel.value), processorLimit: null };
    endNote();
    save(current);
    show();
  });
  limitInput.addEventListener('change', () => {
    const typed = String(limitInput.value ?? '').trim() === '' ? Number.NaN : Number(limitInput.value);
    // Out of range: kept to the range, and the range is said.
    if (Number.isFinite(typed) && (typed < PROCESSOR_LIMIT_MIN || typed > PROCESSOR_LIMIT_MAX)) sayRange();
    else endNote();
    current = { ...current, processorLimit: normalizeProcessorLimit(limitInput.value) };
    save({ processorLimit: current.processorLimit });
    show();
  });
  root.querySelector('[data-act="processor-about"]')?.addEventListener('click', (event) => {
    event.preventDefault();
    openAbout(root);
  });
}

/** Close Settings and show the About tab's "Processor use" section. */
export function openProcessorAbout(root) {
  if (!isTabShown('about', getState().settings)) return;
  (root.closest?.('[data-settings-modal]') || root).querySelector?.('[data-act="close"]')?.click();
  document.querySelector('.mode-btn[data-mode="about"]')?.click();
  showProcessorSection();
}

function revealProcessorSection(section) {
  section?.scrollIntoView?.({ block: 'start' });
  section?.focus?.({ preventScroll: true });
}

/** The About tab's code loads on first open, so its section may arrive a
 *  moment after the click: wait for it (briefly) and show it then. */
function showProcessorSection() {
  const section = document.getElementById('about-processor-use');
  if (section) {
    revealProcessorSection(section);
    return;
  }
  const viewHost = document.getElementById('view-host');
  if (!viewHost || typeof MutationObserver !== 'function') return;
  let timer = 0;
  const observer = new MutationObserver(() => {
    const mounted = document.getElementById('about-processor-use');
    if (!mounted) return;
    done();
    revealProcessorSection(mounted);
  });
  function done() {
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(viewHost, { childList: true, subtree: true });
  timer = setTimeout(done, 3000);
}
